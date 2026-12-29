import {NextRequest} from 'next/server';
import {checkOutput} from '../../../lib/gateway'
import {z} from 'zod';
import {db} from '../../../lib/db';
import {actor, failure,limit,requireRole,RequestError} from '../../../lib/beta-access';
import {sameOrigin} from '../../../lib/security';
import {agentId,avatarSchema,avatars,voiceIdSchema,profiles,days} from '../../../lib/crew';
import {orchestrate} from '../../../lib/orchestrator';
import {aiConfig} from '../../../lib/ai';
import {triggers,recipes} from '../../../lib/roster';
import {nextOccurrence,schedule,work,queueManual} from '../../../lib/automation';
import {metrics} from '../../../lib/metrics';
export const maxDuration=90;
const id=z.string().min(1).max(150);
const customer=z.email().max(254).toLowerCase().optional();
const retention=z.number().int().min(1).max(365);
const input=z.discriminatedUnion('action',[
 z.object({action:z.literal('talk'),question:z.string().trim().min(1).max(3000),agent:agentId,channel:z.enum(['text','voice']),requestId:z.uuid(),customer,days:retention.default(30)}),
 z.object({action:z.literal('profile'),agent:agentId,avatar:avatarSchema,voiceId:voiceIdSchema}),
 z.object({action:z.literal('remember'),customer,note:z.string().trim().min(1).max(600),days:retention}),
 z.object({action:z.literal('forget'),id}),
 z.object({action:z.literal('clear'),agent:agentId}),
 z.object({action:z.literal('create'),name:z.string().trim().min(1).max(100),brief:z.string().trim().min(1).max(1500),recipe:z.enum(recipes),trigger:z.enum(triggers),start:z.iso.datetime().optional()}),
 z.object({action:z.literal('toggle'),id,active:z.boolean()}),
 z.object({action:z.literal('run'),id}),
 z.object({action:z.literal('retry'),id}),
 z.object({action:z.literal('process')}),
 z.object({action:z.literal('read'),id})
]);
const safe={headers:{'Cache-Control':'private, no-store'}};
export async function GET(req:NextRequest){
 try{
 const user=await actor(req),{tenantId,role}=user;
 requireRole(role,'owner','admin','agent','reviewer');
 const query=req.nextUrl.searchParams;
 const tab=query.get('tab');
 if(tab==='metrics')return Response.json(await metrics(tenantId),safe);
 if(tab==='flows'){
 const [rules,jobs,notes]=await Promise.all([
  db.automation.findMany({where:{tenantId},orderBy:{createdAt:'desc'}}),
  db.job.findMany({where:{tenantId,kind:'automation'},orderBy:{createdAt:'desc'},take:50,select:{id:true,status:true,attempts:true,dueAt:true,createdAt:true,error:true,key:true}}),
  db.record.findMany({where:{tenantId,kind:'notification'},orderBy:{createdAt:'desc'},take:40})
 ]);
 return Response.json({role,rules,jobs,notes,scheduler:!!process.env.CRON_SECRET},safe);
 }
 requireRole(role,'owner','admin','agent');
 const expiry={gt:new Date()};
 const agent=agentId.catch('manager').parse(query.get('agent'));
 const [team,history,memories]=await Promise.all([
 profiles(tenantId),db.turn.findMany({where:{tenantId,userId:user.id,agent,expiresAt:expiry},orderBy:{createdAt:'desc'},take:40,select:{id:true,channel:true,question:true,answer:true,detail:true,createdAt:true,expiresAt:true}}),
 db.memory.findMany({where:{tenantId,expiresAt:expiry},orderBy:{createdAt:'desc'},take:150})
 ]);
 return Response.json({role,team,avatars:avatars(),history:history.reverse(),memories,voice:!!process.env.ELEVENLABS_API_KEY?.trim()&&user.tenant.mode==='live'&&!!aiConfig().key},safe);
 }catch(e){return failure(e)}
}
export async function POST(req:NextRequest){
 try{
 if(!sameOrigin(req))throw new RequestError('Invalid origin.',403);
 const user=await actor(req),{tenantId,role,id:userId}=user;
 requireRole(role,'owner','admin','agent');
 await limit('crew:'+userId,40);
 if(Number(req.headers.get('content-length'))>24000)throw new RequestError('Request too large.',413);
 const v=input.safeParse(await req.json().catch(()=>null));
 if(!v.success)throw new RequestError('Check the required fields and try again.');
 const b=v.data;
 const audit=(title:string)=>db.record.create({data:{tenantId,kind:'audit',title,body:userId}});
 if(b.action==='talk'){
  const demo=user.tenant.mode==='demo';
  if(b.channel==='voice'&&(demo||!process.env.ELEVENLABS_API_KEY))throw new RequestError('Voice is not configured.',403);
  const {question,channel,requestId,agent}=b;
  const existing=await db.turn.findFirst({where:{tenantId,userId,requestId,expiresAt:{gt:new Date()}}});
  if(existing){
   if(existing.agent!==agent||existing.channel!==channel||existing.question!==question||(JSON.parse(existing.detail).customer??null)!==(b.customer??null))
    throw new RequestError('Request ID already used for a different conversation.',409)
   return Response.json({turn:existing},safe)
  }
  await limit('talk:'+tenantId,16);
  // Reserve before spending provider tokens. Ambiguous failures cannot be retried under the same ID.
  const key='turn:'+userId+':'+requestId
  try{
   await db.job.create({data:{tenantId,key,kind:'turnClaim',status:'reserved',dueAt:days(b.days),payload:'{}'}})
  }catch(e){
   if(e&&typeof e==='object'&&'code' in e&&e.code==='P2002')
    throw new RequestError('This request has already been claimed. Refresh the conversation.',409)
   throw e
  }
  const output=await orchestrate({tenantId,userId,agent,demo,customer:b.customer,question,voice:channel==='voice',signal:req.signal});
  if(req.signal.aborted)throw new RequestError('Conversation interrupted.',409);
  const [turn]=await db.$transaction([db.turn.create({data:{tenantId,userId,requestId,agent,channel,question,...output,expiresAt:days(b.days)}}),audit('Agent conversation · '+agent),db.job.update({where:{tenantId_key:{tenantId,key}},data:{status:'completed'}})]);
  return Response.json({turn},safe);
 }
 if(b.action==='clear'){
  await db.$transaction([db.turn.deleteMany({where:{tenantId,userId,agent:b.agent}}),audit('Personal chat history cleared')]);
 }else{
 requireRole(role,'owner','admin');
 if(b.action==='profile'){
  if(b.avatar&&!avatars().includes(b.avatar))throw new RequestError('Unknown avatar.');
  const {agent,voiceId,avatar}=b;
  await db.$transaction([db.agentProfile.upsert({where:{tenantId_agent:{tenantId,agent}},update:{voiceId,avatar},create:{tenantId,agent,voiceId,avatar}}),audit('Updated profile · '+agent)]);
 }else if(b.action==='remember'){
  checkOutput(b.note)
  if(await db.memory.count({where:{tenantId,expiresAt:{gt:new Date()}}})>=150)throw new RequestError('Remove an old note before adding another.');
  await db.$transaction([db.memory.create({data:{tenantId,customer:b.customer,note:b.note,expiresAt:days(b.days)}}),audit('Shared memory added')]);
 }else if(b.action==='create'){
  if(await db.automation.count({where:{tenantId}})>=25)throw new RequestError('Workflow limit reached.');
  const {name,brief,trigger,recipe}=b;
  const nextAt=nextOccurrence(trigger,new Date())?(b.start?new Date(b.start):nextOccurrence(trigger,new Date())):null;
  await db.$transaction([db.automation.create({data:{tenantId,name,brief,trigger,recipe,nextAt}}),audit('Workflow created')]);
 }else if(b.action==='process'||b.action==='run'){
  await limit('tick:'+tenantId,10);
  if(b.action==='run')await queueManual(tenantId,b.id);
  await schedule(tenantId);
  await work(tenantId);
  await audit('Workflow queue processed');
 }else{
  const where={id:b.id,tenantId};
  const change=b.action==='toggle'?db.automation.updateMany({where,data:{active:b.active}}):
   b.action==='read'?db.record.updateMany({where:{...where,kind:'notification'},data:{status:'read'}}):
   b.action==='forget'?db.memory.deleteMany({where}):
   db.job.updateMany({where:{...where,kind:'automation',status:'failed'},data:{attempts:0,status:'queued',dueAt:new Date(),error:null}});
  if(!(await change).count)throw new RequestError('Record unavailable.',404);
  await audit('Workspace update · '+b.action);
 }
 }
 return Response.json({ok:true});
 }catch(e){return failure(e)}
}
