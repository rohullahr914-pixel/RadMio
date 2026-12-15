import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cosine, extract } from '../lib/beta-knowledge';
import { replyMime } from '../lib/beta-gmail';

test('knowledge ingestion retains CSV field context and semantic ranking works',async()=>{
  const csv=new File(['Plan,Price\nGrowth,"$299, monthly"\n'],'plans.csv');
  assert.equal(await extract(csv),'Plan: Growth | Price: $299, monthly');
  assert.equal(cosine([1,0],[1,0]),1);
  assert.equal(cosine([1,0],[0,1]),0);
  await assert.rejects(extract(new File(['fake'],'test.pdf')),/valid PDF/);
});
test('Gmail replies preserve threading and encode untrusted subjects and body',()=>{
  const raw=replyMime({email:'customer@example.com',body:'Inquiry',subject:'Plan\r\nBcc: ignored',messageId:'<original@example.com>'},'owner@example.com','Résumé','approval-id');
  const mime=Buffer.from(raw,'base64url').toString();
  assert.match(mime,/\r\nIn-Reply-To: <original@example.com>\r\n/);
  assert.match(mime,/Message-ID: <approval-id@radmio.app>/);
  assert.doesNotMatch(mime,/\r\nBcc:/);
  assert.match(mime,new RegExp(Buffer.from('Résumé').toString('base64')));
  assert.throws(()=>replyMime({email:'x@example.com\r\nBcc:y@example.com',body:'Hi'},'owner@example.com','Reply','id'));
});

const base=process.env.TEST_URL;
test('beta supports persistent runs, document search, review, invitations, and role boundaries',{skip:!base},async()=>{
  async function req(path:string,data?:object,cookie=''){
    const upload=data instanceof FormData;
    const response=await fetch(base+path,{
      method:data?'POST':'GET',headers:{Origin:base!,Cookie:cookie,...(upload?{}:{'Content-Type':'application/json'})},
      body:upload?data:data?JSON.stringify(data):undefined,
    });
    return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
  }
  const demo=await req('/api/auth',{action:'demo'});
  assert.equal(demo.status,200);
  const cookie=demo.cookie!;
  assert.equal((await req('/api/beta',undefined,cookie)).body.mode,'demo');
  assert.equal((await req('/api/beta/oauth',{},cookie)).status,400);
  const upload=new FormData();upload.set('file',new File(['Product,Feature\nZebra,Waterproof\n'],'catalog.csv'));
  assert.equal((await req('/api/beta',upload,cookie)).status,200);
  const sources=await req('/api/beta',{action:'search',body:'Zebra waterproof'},cookie);
  assert.equal(sources.body.sources[0].title,'catalog.csv');
  const data={action:'enqueue',key:crypto.randomUUID(),email:'zebra@example.test',body:'Zebra waterproof'};
  assert.equal((await req('/api/beta',data,cookie)).status,200);
  assert.equal((await req('/api/beta',data,cookie)).status,200);
  assert.equal((await req('/api/beta',undefined,cookie)).body.jobs.length,1);
  assert.equal((await req('/api/beta',{action:'run'},cookie)).status,200);
  const workspace=(await req('/api/workspace',undefined,cookie)).body;
  const draft=workspace.records.find((r:{kind:string})=>r.kind==='approval');
  const lead=workspace.records.find((r:{kind:string})=>r.kind==='lead');
  assert.equal(JSON.parse(draft.meta).sources[0].title,'catalog.csv');
  const other=await req('/api/auth',{action:'demo'});
  assert.equal((await req('/api/beta',{action:'edit',id:draft.id,body:'Wrong tenant'},other.cookie)).status,404);
  assert.equal((await req('/api/beta',{action:'stage',id:lead.id,value:'qualified'},cookie)).status,200);
  assert.equal((await req('/api/beta',{action:'edit',id:draft.id,body:'Reviewed reply'},cookie)).status,200);
  assert.equal((await req('/api/beta',{action:'review',id:draft.id,value:'approved'},cookie)).status,200);
  assert.equal((await req('/api/beta',{action:'send',id:draft.id},cookie)).status,400);
  const updated=(await req('/api/workspace',undefined,cookie)).body.records;
  assert.equal(updated.find((r:{id:string})=>r.id===draft.id).body,'Reviewed reply');
  assert(updated.some((r:{status:string})=>r.status==='demo delivered'));
  const password='secure-beta-passphrase';
  const owner=await req('/api/auth',{action:'register',email:`owner-${crypto.randomUUID()}@example.test`,password});
  assert.equal(owner.status,200);
  const email=`agent-${crypto.randomUUID()}@example.test`;
  const link=await req('/api/beta',{action:'invite',email,value:'agent'},owner.cookie);
  assert.equal(link.status,200);
  const member=await req('/api/auth',{action:'register',email,password,invite:link.body.invite});
  assert.equal(member.status,200);
  assert.equal((await req('/api/beta',undefined,member.cookie)).body.role,'agent');
  assert.equal((await req('/api/beta',{action:'review',id:draft.id,value:'approved'},member.cookie)).status,403);
  assert.equal((await req('/api/beta/oauth',{},member.cookie)).status,403);
  assert.equal((await req('/api/auth',{action:'register',email,password,invite:link.body.invite})).status,400);
});
