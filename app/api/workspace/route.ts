import { NextRequest, NextResponse } from 'next/server';
import { db } from '../../../lib/db';
import { rank, sameOrigin } from '../../../lib/security';
import { z } from 'zod';
import { aiConfig, draftResponse } from '../../../lib/ai';
export async function GET(req:NextRequest) {
 const s=await session(req);if(!s)return NextResponse.json({error:'Sign in required'},{status:401});
 const [tenant,records]=await Promise.all([db.tenant.findUnique({where:{id:s.user.tenantId},select:{name:true}}),db.record.findMany({where:{tenantId:s.user.tenantId},orderBy:{createdAt:'desc'}})]);
 return NextResponse.json({tenant,records,provider:aiConfig().key?`${aiConfig().name} · live AI`:'Demo · deterministic',model:aiConfig().model,aiConfigured:!!aiConfig().key,demo:process.env.DEMO_MODE==='true'});
}
async function session(req:NextRequest){const id=req.cookies.get('radmio')?.value;if(!id)return null;return db.session.findFirst({where:{id,expiresAt:{gt:new Date()}},include:{user:true}});}
const input=z.object({action:z.enum(['inquiry','knowledge','task','approve','reject','complete']),title:z.string().max(150).optional(),body:z.string().max(6000).optional(),email:z.email().optional(),id:z.string().optional()});
export async function POST(req:NextRequest) {
 try {
 if(!sameOrigin(req))return NextResponse.json({error:'Invalid origin'},{status:403});
 const s=await session(req);if(!s)return NextResponse.json({error:'Sign in required'},{status:401});
 const b=input.parse(await req.json()),tenantId=s.user.tenantId;
 if(['approve','reject','complete'].includes(b.action)) {
 if(!b.id)throw Error('Record ID required');
 await db.$transaction(async tx=>{
 const r=await tx.record.findFirst({where:{id:b.id,tenantId}});if(!r)throw Error('Record not found');
 if(b.action==='complete'&&r.kind==='task')await tx.record.update({where:{id:r.id},data:{status:'completed'}});
 else if(['approve','reject'].includes(b.action)&&r.kind==='approval'&&r.status==='pending') {
 const status=b.action==='approve'?'approved':'rejected';
 const changed=await tx.record.updateMany({where:{id:r.id,tenantId,status:'pending'},data:{status}});if(!changed.count)throw Error('Already reviewed');
 const meta=JSON.parse(r.meta);
 await tx.record.updateMany({where:{id:meta.inquiryId,tenantId,kind:'inquiry'},data:{status:b.action==='approve'?'demo delivered':'rejected'}});
 }else throw Error('Invalid transition');
 await tx.record.create({data:{tenantId,kind:'audit',title:b.action,body:`${s.user.email} reviewed ${r.title}`,meta:JSON.stringify({recordId:r.id})}});
 });
 }else if(b.action==='knowledge'||b.action==='task') {
 if(!b.title?.trim()||!b.body?.trim())throw Error('Title and content required');
 await db.$transaction([db.record.create({data:{tenantId,kind:b.action,title:b.title,body:b.body,status:b.action==='task'?'open':'active'}}),db.record.create({data:{tenantId,kind:'audit',title:`Created ${b.action}`,body:b.title}})]);
 }else {
 if(!b.body?.trim()||!b.email)throw Error('Customer email and inquiry required');
 const docs=rank(b.body,await db.record.findMany({where:{tenantId,kind:'knowledge'}}));
 const {response,provider}=await draftResponse(b.body,docs);
 await db.$transaction(async tx=>{
 const inquiry=await tx.record.create({data:{tenantId,kind:'inquiry',title:b.email!,body:b.body!,status:'awaiting approval',meta:JSON.stringify({response,provider,sources:docs.map(d=>({id:d.id,title:d.title}))})}});
 const existing=await tx.record.findFirst({where:{tenantId,kind:'lead',title:b.email}});
 if(!existing)await tx.record.create({data:{tenantId,kind:'lead',title:b.email!,body:b.body!,status:'new',meta:JSON.stringify({inquiryId:inquiry.id})}});
 await tx.record.createMany({data:[{tenantId,kind:'task',title:`Follow up with ${b.email}`,body:'Review the inquiry and arrange a discovery call. Due within 24 hours.',status:'open',meta:JSON.stringify({dueAt:new Date(Date.now()+86400000).toISOString(),inquiryId:inquiry.id})},{tenantId,kind:'approval',title:`Response to ${b.email}`,body:response,status:'pending',meta:JSON.stringify({inquiryId:inquiry.id,provider,sources:docs.map(d=>({id:d.id,title:d.title}))})},{tenantId,kind:'audit',title:'Workflow completed',body:'Support drafted a grounded response; Sales captured a lead; Operations created a follow-up. Human approval required.',meta:JSON.stringify({inquiryId:inquiry.id,provider})}]});
 });
 }
 return NextResponse.json({ok:true});
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:'Request failed'},{status:400});}
}
