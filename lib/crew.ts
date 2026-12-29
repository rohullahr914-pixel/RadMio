import {z} from 'zod';
import {db} from './db';
import {agents,type Agent,type Profile} from './roster';

export const agentId=z.enum(agents);
export const voiceIdSchema=z.string().regex(/^[a-zA-Z0-9_-]{8,48}$/);
export const avatarSchema=z.union([z.literal(''),z.string().regex(/^\/avatars\/[a-zA-Z0-9_-]{1,64}\.(?:vrm|glb)$/)]);
export function avatars(){
 const entries=['/avatars/business-01.vrm','/avatars/business-02.vrm','/avatars/business-03.vrm',...(process.env.RADMIO_AVATARS||'').split(',').map(p=>p.trim())];
 return Array.from(new Set(entries.filter(p=>p&&avatarSchema.safeParse(p).success)));
}
function defaultProfile(agent:Agent):Profile{
 const voice=voiceIdSchema.safeParse(process.env['ELEVENLABS_VOICE_'+agent.toUpperCase()]||process.env.ELEVENLABS_VOICE_ID);
 return {agent,voiceId:voice.success?voice.data:'JBFqnCBsd6RMkjVDRZzb',avatar:avatars()[agents.indexOf(agent)]||''};
}
export async function agentProfile(tenantId:string,key:string){
 const agent=agentId.parse(key);
 const row=await db.agentProfile.findUnique({where:{tenantId_agent:{tenantId,agent}}});
 if(!row)return defaultProfile(agent);
 return {agent,voiceId:row.voiceId,avatar:avatars().includes(row.avatar)?row.avatar:''};
}
export async function profiles(tenantId:string) {
 const rows=await db.agentProfile.findMany({where:{tenantId}});
 return agents.map(agent=>{
 const row=rows.find(r=>r.agent===agent);
 return row?{agent,avatar:avatars().includes(row.avatar)?row.avatar:'',voiceId:row.voiceId}:defaultProfile(agent);
 });
}
export async function lastAnswer(tenantId:string,userId:string,agent:string){
 const turn=await db.turn.findFirst({where:{tenantId,userId,agent:agentId.parse(agent),channel:'voice',expiresAt:{gt:new Date()},createdAt:{gt:new Date(Date.now()-120000)}},orderBy:{createdAt:'desc'},select:{answer:true}});
 return turn?.answer||'';
}
export const days=(n:number)=>new Date(Date.now()+n*86400000);
export async function memoryContext(tenantId:string,customer?:string){
 const where={tenantId,expiresAt:{gt:new Date()}};
 const fields={select:{note:true},orderBy:{createdAt:'desc' as const},take:8};
 const [notes,preferences,history]=await Promise.all([
  db.memory.findMany({...fields,where:{...where,customer:null}}),
  customer?db.memory.findMany({...fields,where:{...where,customer}}):[],
  customer?db.record.findMany({where:{tenantId,title:customer,kind:'inquiry'},orderBy:{createdAt:'desc'},take:4,select:{body:true,status:true}}):[]
 ]);
 return {notes:notes.map(n=>n.note),preferences:preferences.map(n=>n.note),interactions:history.map(h=>({...h,body:h.body.slice(0,500)}))};
}
