import {suspicious} from '../../../lib/gateway'
import {sessionId} from '../../../lib/security'
import {triggerEvent} from '../../../lib/automation';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '../../../lib/db';
import { rank, sameOrigin } from '../../../lib/security';
import { z } from 'zod';
import { aiConfig } from '../../../lib/ai';
import { limit, requireRole, RequestError } from '../../../lib/beta-access';
export async function GET(req:NextRequest) {
 const s=await session(req);if(!s&&req.nextUrl.searchParams.get('optional')==='1')return NextResponse.json(null,{headers:{'Cache-Control':'private,no-store'}});if(!s)return NextResponse.json({error:'Sign in required'},{status:401});
 const [tenant,records]=await Promise.all([db.tenant.findUnique({where:{id:s.user.tenantId},select:{name:true,mode:true}}),db.record.findMany({where:{tenantId:s.user.tenantId,kind:{in:['document','knowledge','audit','approval','lead','inquiry','task']}},orderBy:{createdAt:'desc'},take:1000})]);
 return NextResponse.json({tenant,records,role:s.user.role,provider:tenant?.mode==='demo'?'Demo · deterministic':aiConfig().key?`${aiConfig().name} · live AI`:'AI not configured',model:aiConfig().model,aiConfigured:tenant?.mode==='live'&&!!aiConfig().key,demo:process.env.DEMO_MODE==='true'},{headers:{'Cache-Control':'no-store'}});
}
async function session(req:NextRequest){const id=req.cookies.get('radmio')?.value;if(!id)return null;return db.session.findFirst({where:{id:sessionId(id),expiresAt:{gt:new Date()}},include:{user:true}});}
const input=z.object({action:z.enum(['inquiry','knowledge','task','approve','reject','complete']),title:z.string().max(150).optional(),body:z.string().max(6000).optional(),email:z.email().optional(),id:z.string().optional()});
export async function POST(req:NextRequest) {
 try {
 if(!sameOrigin(req))return NextResponse.json({error:'Invalid origin'},{status:403});
 const s=await session(req);if(!s)return NextResponse.json({error:'Sign in required'},{status:401});
 const b=input.parse(await req.json()),tenantId=s.user.tenantId;
 await limit(`workspace:${s.user.id}`,40);
 if(['approve','reject'].includes(b.action))requireRole(s.user.role,'owner','admin','reviewer');
 else requireRole(s.user.role,'owner','admin','agent');
 if(['approve','reject','complete'].includes(b.action)) {
 if(!b.id)throw Error('Record ID required');
 await db.$transaction(async tx=>{
 const r=await tx.record.findFirst({where:{id:b.id,tenantId}});if(!r)throw Error('Record not found');
 if(b.action==='complete'&&r.kind==='task'){
  const changed=await tx.record.updateMany({where:{tenantId,id:r.id,status:'open'},data:{status:'completed'}});
  if(!changed.count)throw new RequestError('Task already closed.',409);
  await triggerEvent(tx,tenantId,'taskDone',r.id);
 }
 else if(['approve','reject'].includes(b.action)&&r.kind==='approval'&&r.status==='pending') {
 const status=b.action==='approve'?'approved':'rejected';
 const changed=await tx.record.updateMany({where:{id:r.id,tenantId,status:'pending'},data:{status}});if(!changed.count)throw Error('Already reviewed');
 const meta=JSON.parse(r.meta);
 if(!meta.inquiryId||(meta.delivery&&meta.delivery!=='simulation'))throw new RequestError('Review Gmail replies in the beta approval queue.');
 await tx.record.updateMany({where:{id:meta.inquiryId,tenantId,kind:'inquiry'},data:{status:b.action==='approve'?'demo delivered':'rejected'}});
 }else throw Error('Invalid transition');
 await tx.record.create({data:{tenantId,kind:'audit',title:b.action,body:s.user.id,meta:JSON.stringify({recordId:r.id})}});
 });
 }else if(b.action==='knowledge'||b.action==='task') {
 if(b.action==='knowledge'&&suspicious([b.title,b.body].join(' ')))throw new RequestError('Review unsafe knowledge input.',422);
 if(!b.title?.trim()||!b.body?.trim())throw Error('Title and content required');
 await db.$transaction([db.record.create({data:{tenantId,kind:b.action,title:b.title,body:b.body,status:b.action==='task'?'open':'active'}}),db.record.create({data:{tenantId,kind:'audit',title:`Created ${b.action}`,body:b.title}})]);
 }else {
 const tenant=await db.tenant.findUniqueOrThrow({where:{id:tenantId},select:{mode:true}});
 if(tenant.mode!=='demo')throw new RequestError('Use the v0.2 Command Center for live workflows.');
 if(!b.body?.trim()||!b.email)throw Error('Customer email and inquiry required');
 const docs=rank(b.body,await db.record.findMany({where:{tenantId,kind:'knowledge'}}));
 const response=docs.length?`Thank you for your inquiry. ${docs[0].body}`:'Thank you for reaching out. A team member will review your question.';
 const provider='Demo template';
 await db.$transaction(async tx=>{
 const inquiry=await tx.record.create({data:{tenantId,kind:'inquiry',title:b.email!,body:b.body!,status:'awaiting approval',meta:JSON.stringify({response,provider,sources:docs.map(d=>({id:d.id,title:d.title}))})}});
 const existing=await tx.record.findFirst({where:{tenantId,kind:'lead',title:b.email}});
 if(!existing)await tx.record.create({data:{tenantId,kind:'lead',title:b.email!,body:b.body!,status:'new',meta:JSON.stringify({inquiryId:inquiry.id})}});
 await triggerEvent(tx,tenantId,'inquiry',inquiry.id,b.email);
 await tx.record.createMany({data:[{tenantId,kind:'task',title:`Follow up with ${b.email}`,body:'Review the inquiry and arrange a discovery call. Due within 24 hours.',status:'open',meta:JSON.stringify({dueAt:new Date(Date.now()+86400000).toISOString(),inquiryId:inquiry.id})},{tenantId,kind:'approval',title:`Response to ${b.email}`,body:response,status:'pending',meta:JSON.stringify({inquiryId:inquiry.id,provider,sources:docs.map(d=>({id:d.id,title:d.title}))})},{tenantId,kind:'audit',title:'Workflow completed',body:'Support drafted a grounded response; Sales captured a lead; Operations created a follow-up. Human approval required.',meta:JSON.stringify({inquiryId:inquiry.id,provider})}]});
 });
 }
 return NextResponse.json({ok:true});
 }catch(e){return NextResponse.json({error:e instanceof RequestError?e.message:e instanceof z.ZodError?'Invalid workspace request.':'Unable to complete workspace action.'},{status:e instanceof RequestError?e.status:400});}
}
