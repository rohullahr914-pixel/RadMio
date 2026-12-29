import {db} from './db';
import {agents} from './roster';
export async function metrics(tenantId:string){
 const since=new Date(Date.now()-30*86400000);
 const where={tenantId,createdAt:{gte:since}};
 const [runs,voice,jobs,active,inquiries,sent,tasks]=await Promise.all([
 db.record.findMany({where:{...where,kind:'agentRun'},select:{title:true,body:true,status:true,meta:true}}),
 db.record.findMany({where:{...where,kind:'voiceUsage'},select:{meta:true}}),
 db.job.groupBy({by:['status'],where:{...where,kind:{in:['automation','inquiry']}},_count:true}),
 db.turn.findMany({where:{tenantId,createdAt:{gt:new Date(Date.now()-900000)},expiresAt:{gt:new Date()}},distinct:['agent','userId'],select:{agent:true,userId:true}}),
 db.record.findMany({where:{...where,kind:'inquiry'},select:{title:true}}),
 db.record.count({where:{...where,kind:'approval',status:'sent'}}),
 db.record.count({where:{...where,kind:'task',status:'completed'}})
 ]);
 const audio=voice.map(v=>JSON.parse(v.meta));
 const calls=runs.flatMap(r=>JSON.parse(r.meta).calls as {agent:string;cost:number|null;tokens:number}[]);
 const cost=(rows:{cost?:number|null}[])=>rows.length&&rows.every(r=>typeof r.cost==='number')?rows.reduce((n,r)=>n+(r.cost||0),0):null;
 const team=agents.map(agent=>{
  const invoked=runs.filter(r=>r.title===agent||r.body===agent||JSON.parse(r.meta).calls.some((c:{agent:string})=>c.agent===agent));
  return {agent,count:invoked.length,ok:invoked.filter(r=>r.status==='completed').length};
 });
 return {team,jobs:Object.fromEntries(jobs.map(j=>[j.status,j._count])),active:active.length,customers:new Set(inquiries.map(i=>i.title)).size,sent,tasks,seconds:audio.reduce((n,a)=>n+(a.seconds||0),0),characters:audio.reduce((n,a)=>n+(a.characters||0),0),voiceCost:cost(audio),agentCost:cost(calls),tokens:calls.reduce((n,c)=>n+c.tokens,0)};
}
