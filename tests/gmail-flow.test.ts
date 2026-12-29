import {binding} from '../lib/gateway'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '../lib/db';
import { connectMailbox } from '../lib/beta-gmail';
import { runNext, sendApproved, syncMailbox } from '../lib/beta-workflow';
import { addDocument, retrieve } from '../lib/beta-knowledge';

test('Gmail contract, retry recovery and single approved send against local SQLite',{skip:process.env.TEST_LOCAL_GMAIL!=='true'},async t=>{
  if (!process.env.DATABASE_URL?.startsWith('file:')) throw new Error('Use an isolated SQLite test database.');
  const id=randomUUID();
  const email=`mailbox-${id}@example.test`;
  process.env.GOOGLE_CLIENT_ID='fixture';
  process.env.GOOGLE_CLIENT_SECRET='fixture';
  process.env.GOOGLE_REDIRECT_URI='http://localhost/api/beta/oauth/callback';
  process.env.MAIL_TOKEN_KEY='aa'.repeat(32);
  process.env.AI_API_KEY='fixture';
  delete process.env.EMBEDDING_API_KEY;
  let calls=0,sends=0;
  await db.tenant.create({data:{id,name:'Gmail contract fixture',records:{create:{id:`source-${id}`,kind:'knowledge',title:'Zebra policy',body:'Zebra onboarding takes three days.'}}}});
  t.after(async()=>{
    await db.record.deleteMany({where:{tenantId:id}});
    await db.job.deleteMany({where:{tenantId:id}});
    await db.mailbox.deleteMany({where:{tenantId:id}});
    await db.tenant.delete({where:{id}});
    await db.$disconnect();
  });
  t.mock.method(globalThis,'fetch',async (url:string,options?:RequestInit)=>{
    if(url==='https://oauth2.googleapis.com/token') return Response.json({access_token:'test-access',refresh_token:'test-refresh',scope:'https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send'});
    if(url.endsWith('/profile'))return Response.json({emailAddress:email});
    if(url.includes('/messages?'))return Response.json({messages:[{id:'test-message',threadId:'test-thread'}]});
    if(url.includes('/messages/test-message?'))return Response.json({internalDate:String(Date.now()+100),raw:Buffer.from('From: Customer <customer@example.test>\r\nTo: '+email+'\r\nSubject: Zebra onboarding\r\nMessage-ID: <customer@example.test>\r\n\r\nHow long does Zebra onboarding take?').toString('base64url')});
    if(url.endsWith('/chat/completions')){
      if(++calls===1)return new Response(null,{status:429});
      return Response.json({choices:[{message:{content:JSON.stringify({reply:'Zebra onboarding takes three days.',citations:[`source-${id}`],score:65,dueHours:24,followUp:'Offer onboarding details.',intent:'sales'})}}],usage:{total_tokens:100}});
    }
    if(url.endsWith('/messages/send')){
      const sent=JSON.parse(String(options?.body));
      assert.equal(sent.threadId,'test-thread');
      assert.match(Buffer.from(sent.raw,'base64url').toString(),/In-Reply-To: <customer@example.test>/);
      sends++;
      return Response.json({id:'sent-message'});
    }
    if(url.endsWith('/embeddings')){
      const {input}=JSON.parse(String(options?.body)) as {input:string[]};
      return Response.json({data:input.map((_,index)=>({index,embedding:[1,0]}))});
    }
    throw new Error('Unexpected fixture request.');
  });
  await connectMailbox(id,'fixture-code','fixture-verifier');
  const mailbox=await db.mailbox.findUniqueOrThrow({where:{tenantId:id}});
  assert(!mailbox.encryptedToken.includes('test-refresh'));
  assert.equal(await syncMailbox(id),1);
  assert.equal(await syncMailbox(id),0);
  await runNext(id);
  const retry=await db.job.findFirstOrThrow({where:{tenantId:id}});
  assert.equal(retry.status,'retry');
  assert(retry.dueAt.getTime()>Date.now());
  await db.job.update({where:{id:retry.id},data:{dueAt:new Date()}});
  await runNext(id);
  const draft=await db.record.findFirstOrThrow({where:{tenantId:id,kind:'approval'}});
  assert.equal(draft.status,'pending');
  await assert.rejects(sendApproved(id,draft.id,'fixture-reviewer'),/approved reply/);
  await db.record.update({where:{id:draft.id},data:{status:'approved'}});
  await assert.rejects(sendApproved(id,draft.id,'fixture-reviewer'),/expired or changed/)
  const info=JSON.parse(draft.meta),expires=Date.now()+60000,reviewerId='fixture-reviewer'
  const target=await db.job.findFirstOrThrow({where:{tenantId:id,id:info.jobId}})
  await db.record.update({where:{id:draft.id},data:{status:'approved',meta:JSON.stringify({...info,expires,reviewerId,binding:binding(id,draft.id,draft.body,target.payload,reviewerId,expires)})}})
  const concurrent=await Promise.allSettled([sendApproved(id,draft.id,'fixture-reviewer'),sendApproved(id,draft.id,'fixture-reviewer')]);
  assert.equal(concurrent.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(sends,1);
  assert.equal((await db.record.findUniqueOrThrow({where:{id:draft.id}})).status,'sent');
  process.env.EMBEDDING_API_KEY='fixture';
  await addDocument(id,'Delivery handbook','Apples travel by road.',true);
  assert.equal((await retrieve(id,'Fruit transport',true))[0].title,'Delivery handbook');
});
