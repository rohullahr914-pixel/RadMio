import {searchSources} from './research'
import {narrate} from './narration'
import {randomUUID} from 'node:crypto';
import type {Automation, Prisma} from '@prisma/client';
import {db} from './db';
import {orchestrate,workload} from './orchestrator';
import {RequestError,limit} from './beta-access';

const intervals:Record<string,number>={hourly:3600000,daily:86400000,weekly:604800000};
export function nextOccurrence(trigger:string,start:Date,now=new Date()){
 const period=intervals[trigger];
 if(!period)return null;
 return new Date(start.getTime()+period*Math.max(1,Math.floor((now.getTime()-start.getTime())/period)+1));
}
async function queue(tx:Prisma.TransactionClient,rule:Automation,event:string,customer?:string){
 const tenantId=rule.tenantId,key='rule:'+rule.id+':'+event;
 await tx.job.upsert({where:{tenantId_key:{tenantId,key}},create:{tenantId,key,kind:'automation',payload:JSON.stringify({ruleId:rule.id,customer})},update:{}});
}
export async function triggerEvent(tx:Prisma.TransactionClient,tenantId:string,trigger:'taskDone'|'inquiry',event:string,customer?:string){
 const rules=await tx.automation.findMany({where:{tenantId,trigger,active:true}});
 for(const rule of rules)await queue(tx,rule,event,customer);
}
export async function schedule(tenantId?:string){
 const now=new Date();
 const due=await db.automation.findMany({where:{tenantId,active:true,nextAt:{lte:now}},orderBy:{nextAt:'asc'},take:25});
 for(const rule of due)await db.$transaction(async tx=>{
  const changed=await tx.automation.updateMany({where:{tenantId:rule.tenantId,id:rule.id,nextAt:rule.nextAt,active:true},data:{nextAt:nextOccurrence(rule.trigger,rule.nextAt!,now)}});
  if(changed.count)await queue(tx,rule,rule.nextAt!.toISOString());
 });
}
export async function queueManual(tenantId:string,id:string){
 const rule=await db.automation.findFirst({where:{tenantId,id,active:true}});
 if(!rule)throw new RequestError('Active workflow not found.',404);
 await db.$transaction(tx=>queue(tx,rule,randomUUID()));
}
async function prepare(rule:Automation,demo:boolean,email?:string){
 const {tenantId,recipe,brief}=rule;
 if(recipe==='news'){
  if(demo)throw new RequestError('News monitoring requires a live workspace.')
  const sources=await searchSources(brief,true)
  return {body:sources.map(s=>s.title+'\n'+s.url).join('\n\n'),detail:JSON.stringify({sources:sources.map(s=>s.url)})}
 }
 if(recipe==='inventory'){
 const rows=await db.job.findMany({where:{tenantId,kind:'catalog'}})
 const low=rows.map(r=>JSON.parse(r.payload)).filter(i=>Number(i.stock)<=5)
 return {body:'Low stock: '+low.length+'\n'+low.map(p=>p.sku+' · '+p.name+' · '+p.stock).join('\n'),detail:'{}'}
 }
 if(recipe==='briefing'||recipe==='spoken'){
  const s=await workload(tenantId);
  return {body:[recipe==='spoken'?'Operations summary':brief,'Inquiries: '+s.inquiries,'Leads: '+s.leads,'Approved Gmail replies sent: '+s.replies,'Awaiting review: '+s.pending,'Tasks: '+s.completed+' complete, '+s.open+' open.'].join('\n'),detail:'{}'};
 }
 if(recipe==='task')return {body:brief,detail:'{}'};
 const follow=recipe==='followUp';
 const lead=follow?await db.record.findFirst({where:{tenantId,kind:'lead',title:email,status:{notIn:['won','lost']}},orderBy:{createdAt:'desc'}}):null;
 if(follow&&!lead)throw new RequestError('No open lead found. Add a lead before retrying.');
 const result=await orchestrate({tenantId,demo,agent:follow?'sales':'marketing',customer:lead?.title,question:(follow?'Draft a short customer follow-up for review. ':'Draft campaign content for review. ')+brief});
 return {body:result.answer,detail:result.detail};
}
export async function work(tenantId?:string){
 const job=await db.job.findFirst({where:{tenantId,kind:'automation',status:{in:['queued','running','retry']},dueAt:{lte:new Date()}},orderBy:{dueAt:'asc'},include:{tenant:true}});
 if(!job)return false;
 const scope={tenantId:job.tenantId,id:job.id,kind:'automation'};
 const lease=randomUUID();
 const claimed=await db.job.updateMany({where:{...scope,status:job.status,dueAt:job.dueAt,lease:job.lease},data:{status:'running',attempts:{increment:1},lease,dueAt:new Date(Date.now()+120000)}});
 if(!claimed.count)return false;
 const workspace=job.tenantId;
 try{
  const input=JSON.parse(job.payload);
  const rule=await db.automation.findFirst({where:{id:input.ruleId,tenantId:workspace,active:true}});
  if(!rule){await db.job.updateMany({where:{...scope,lease},data:{status:'cancelled',lease:null}});return true;}
  if(job.attempts>=4)throw new RequestError('Retry budget exhausted.');
  await limit('automation:'+workspace,120,86400);
  const {body,detail}=await prepare(rule,job.tenant.mode==='demo',input.customer);
  if(rule.recipe==='spoken'){
 if(job.tenant.mode!=='live')throw new RequestError('Narrated reports require a live workspace.')
 const key='summary:'+job.id
 const report=await db.job.upsert({where:{tenantId_key:{tenantId:workspace,key}},update:{},create:{tenantId:workspace,key,kind:'report',status:'completed',payload:JSON.stringify({name:rule.name,text:body.split('\n').slice(1).join('\n'),detail:{route:[],sources:[]}})}})
 await narrate(workspace,job.id,report,{voice:'manager',language:'en'})
 }
  await db.$transaction(async tx=>{
   const valid=await tx.automation.count({where:{tenantId:workspace,id:rule.id,active:true}});
   const saved=await tx.job.updateMany({where:{...scope,status:'running',lease},data:{status:valid?'completed':'cancelled',lease:null,error:null}});
   if(!saved.count||!valid)return;
   const task=rule.recipe==='task'||rule.recipe==='followUp';
   if(task)await tx.record.create({data:{tenantId:workspace,kind:'task',status:'open',title:rule.name,body,meta:JSON.stringify({jobId:job.id,dueAt:new Date(Date.now()+86400000)})}});
   await tx.record.createMany({data:[
    {tenantId:workspace,kind:'notification',title:rule.name,body,status:'unread',meta:JSON.stringify({...JSON.parse(detail),jobId:job.id,recipe:rule.recipe})},
    {tenantId:workspace,kind:'audit',title:'Workflow completed',body:rule.name,meta:JSON.stringify({jobId:job.id,attempt:job.attempts+1})}
   ]});
  });
 }catch(e){
  const error=e instanceof RequestError?e.message:'Unable to prepare workflow output.';
  const failed=job.attempts>=3;
  await db.$transaction(async tx=>{
   const changed=await tx.job.updateMany({where:{...scope,lease},data:{status:failed?'failed':'retry',dueAt:new Date(Date.now()+60000*2**Math.min(job.attempts,3)),lease:null,error}});
   if(changed.count)await tx.record.create({data:{tenantId:workspace,kind:'audit',title:failed?'Workflow failed':'Workflow retry scheduled',body:error,meta:JSON.stringify({jobId:job.id})}});
  });
 }
 return true;
}
