import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from './db';
import { limit, RequestError, requireRole } from './beta-access';
import { connection, checkCredential, destination, executeAction, proposal, type Credential, type Destination } from './connectors-adapters';
import { providers, providerNames, type Marketplace, type Proposal, type Provider } from './connectors-contract';
import type { Transport } from './connectors-transport';

type User = { id:string; role:string; tenantId:string; tenant:{mode:string} };
type Profile = {credential:Credential;label:string;verified:boolean};
type Config = Profile & {revision:string;binding:string;saved:string};
type Ticket = {revision:string;label:string;draft:Proposal};

const configKind = 'connectorConfig', actionKind = 'connectorAction';
const configKey = (provider:Provider) => 'connector:' + provider;
const audit = (user:User, provider:Provider, status:string, id?:string) => ({
  tenantId:user.tenantId,kind:'audit',title:providerNames[provider] + ' · ' + status,
  body:user.id, meta:JSON.stringify({actionId:id}),
});
const binding = (provider:Provider,target:Destination) => createHash('sha256').update(JSON.stringify([
  provider,target.url,target.tool,provider==='calendar'?process.env.GOOGLE_CLIENT_ID:null,
])).digest('hex');

export const encrypted = () => /^[a-f0-9]{64}$/i.test(process.env.CONNECTOR_TOKEN_KEY || '');
function key() {
  if (!encrypted()) throw new RequestError('Configure the server credential key before linking.',503);
  return Buffer.from(process.env.CONNECTOR_TOKEN_KEY!, 'hex');
}
function sealBytes(data:Buffer,secret:Buffer,context:Buffer){
 const iv=randomBytes(12)
 const cipher=createCipheriv('aes-256-gcm',secret,iv)
 cipher.setAAD(context)
 return Buffer.concat([iv,cipher.update(data),cipher.final(),cipher.getAuthTag()]).toString('base64url')
}
function readBytes(value:string,secret:Buffer,context:Buffer){
 const bytes=Buffer.from(value,'base64url')
 const decipher=createDecipheriv('aes-256-gcm',secret,bytes.subarray(0,12))
 decipher.setAAD(context)
 decipher.setAuthTag(bytes.subarray(-16))
 return Buffer.concat([decipher.update(bytes.subarray(12,-16)),decipher.final()])
}
export function sealConnector(value:unknown,tenantId:string,purpose:string){
 const dataKey=randomBytes(32)
 const aad=Buffer.from(JSON.stringify(['connectors-v2',tenantId,purpose]))
 try{
  return ['v2',sealBytes(dataKey,key(),aad),sealBytes(Buffer.from(JSON.stringify(value)),dataKey,aad)].join('.')
 }finally{dataKey.fill(0)}
}
export function openConnector<T>(sealed:string,tenantId:string,purpose:string):T{
 const previous=process.env.CONNECTOR_PREVIOUS_KEY
 const keys=[key()]
 if(previous&&/^[a-f0-9]{64}$/i.test(previous))keys.push(Buffer.from(previous,'hex'))
 for(const master of keys){
  try{
   if(!sealed.startsWith('v2.')){
    const context=Buffer.from(JSON.stringify(['connectors-v1',tenantId,purpose]))
    return JSON.parse(readBytes(sealed,master,context).toString())
   }
   const parts=sealed.split('.')
   if(parts.length!==3)break
   const aad=Buffer.from(JSON.stringify(['connectors-v2',tenantId,purpose]))
   const dataKey=readBytes(parts[1],master,aad)
   try{return JSON.parse(readBytes(parts[2],dataKey,aad).toString())}
   finally{dataKey.fill(0)}
  }catch{continue}
 }
 throw new RequestError('Cannot read encrypted connector data. Check the deployment key.',503)
}

export function requireLive(user:User) {
  if(user.tenant.mode!=='live') throw new RequestError('External actions require a live workspace.',403);
  requireRole(user.role,'owner','admin','reviewer','agent');
}

function resolveConfig(user:User,provider:Provider,payload?:string) {
  const target=destination(provider);
  if (!target || !payload) return;
  const config=openConnector<Config>(payload,user.tenantId,configKey(provider));
  if (config.credential.provider!==provider || config.binding!==binding(provider,target)) return;
  return {config,target};
}

export async function marketplace(user:User):Promise<Marketplace> {
  const live=user.tenant.mode==='live',tenantId=user.tenantId;
  requireRole(user.role,'owner','admin','agent','reviewer');
  const canRead=live&&encrypted();
  const [configs, pending, history]=canRead ? await Promise.all([
    db.job.findMany({where:{tenantId,kind:configKind}}),
    db.job.findMany({where:{tenantId,kind:actionKind,status:{in:['pending','approved']},dueAt:{gt:new Date()}},orderBy:{createdAt:'asc'},take:50}),
    db.job.findMany({where:{tenantId,kind:actionKind,OR:[{status:{notIn:['pending','approved']}},{dueAt:{lte:new Date()}}]},orderBy:{createdAt:'desc'},take:15}),
  ]) : [[],[],[]];
  const revisions = new Map<Provider,string>();
  const settings=providers.map(provider=>{
    const row=configs.find(item=>item.key===configKey(provider));
    const target=destination(provider);
    const {config}=resolveConfig(user,provider,row?.payload)||{};
    if (config) revisions.set(provider,config.revision);
    return {provider,available:canRead&&!!target,linked:!!row,target:live?target?.label:undefined,
      label:config?.label,verified:config?.verified,saved:config?.saved};
  });
  const actions=[...pending,...history].map(row=>{
    const ticket=openConnector<Ticket>(row.payload,tenantId,row.id);
    const active=ticket.revision===revisions.get(ticket.draft.provider);
    const expired=['approved','pending'].includes(row.status)&&row.dueAt.getTime()<=Date.now();
    return {id:row.id,status:expired?'expired':row.status,created:row.createdAt.toISOString(),active,label:ticket.label,draft:ticket.draft};
  });
  return {settings,actions,live,role:user.role,voice:live&&!!process.env.ELEVENLABS_API_KEY?.trim(),encrypted:canRead};
}

export async function saveProfile(user:User,profile:Profile) {
  requireLive(user);
  requireRole(user.role,'owner');
  const provider=profile.credential.provider, tenantId=user.tenantId, target=destination(provider);
  if(!target) throw new RequestError('Connector unavailable on this server.',503);
  const key=configKey(provider);
  const payload=sealConnector({...profile,saved:new Date().toISOString(),revision:randomUUID(),binding:binding(provider,target)},tenantId,key);
  await db.$transaction([
    db.job.upsert({where:{tenantId_key:{tenantId,key}},create:{tenantId,key,payload,kind:configKind,status:'configured'},update:{payload}}),
    db.record.create({data:audit(user,provider,'credentials saved')}),
  ]);
}

const mutation=z.discriminatedUnion('action',[
  z.strictObject({action:z.literal('connect'),details:connection}),
  z.strictObject({action:z.literal('disconnect'),provider:z.enum(providers)}),
  z.strictObject({action:z.literal('draft'),draft:proposal}),
  z.strictObject({action:z.enum(['approve','reject','execute']),id:z.uuid()}),
]);

export async function changeConnector(user:User,input:unknown,send?:Transport) {
  requireLive(user);
  const parsed=mutation.safeParse(input);
  if (!parsed.success) throw new RequestError('Check the connector fields, message length and destination.');
  const data=parsed.data;
  const tenantId=user.tenantId;
  if(data.action==='disconnect'){
    requireRole(user.role,'owner');
    await db.$transaction([
      db.job.deleteMany({where:{tenantId,kind:configKind,key:configKey(data.provider)}}),
      db.record.create({data:audit(user,data.provider,'disconnected')}),
    ]);
    return 'Local credentials removed. Revoke access with the provider if needed.';
  }
  key();
  if(data.action==='connect'){
    requireRole(user.role,'owner');
    const target=destination(data.details.provider);
    if(!target) throw new RequestError('Connector unavailable on this server.',503);
    let checked:Profile;
    try { checked=await checkCredential(data.details,target,send); }
    catch {
      await db.record.create({data:audit(user,data.details.provider,'connection check failed')});
      throw new RequestError('Connection check failed. Verify the destination, permissions and credentials.',502);
    }
    await saveProfile(user,checked);
    return checked.verified?'Connection checked and saved.':'Credentials saved. The first approved request will test this endpoint.';
  }
  if(data.action==='draft'){
    requireRole(user.role,'owner','admin','agent');
    const draft=data.draft, provider=draft.provider;
    if (draft.provider==='calendar'&&Date.parse(draft.start)<=Date.now()) throw new RequestError('Choose a future appointment.');
    const row=await db.job.findFirst({where:{tenantId,key:configKey(provider),kind:configKind}});
    const {config}=resolveConfig(user,provider,row?.payload)||{};
    if(!config) throw new RequestError('Link this service before creating a draft.',409);
    const outstanding=await db.job.count({where:{tenantId,kind:actionKind,status:{in:['approved','pending']},dueAt:{gt:new Date()}}});
    if(outstanding>=50) throw new RequestError('Review open actions first.',409);
    const id=randomUUID(),dueAt=new Date(Date.now()+86400000);
    const payload=sealConnector({draft,label:config.label,revision:config.revision},tenantId,id);
    await db.$transaction([
      db.job.create({data:{id,tenantId,key:'action:'+id,kind:actionKind,payload,status:'pending',dueAt}}),
      db.record.create({data:audit(user,provider,'draft submitted',id)}),
    ]);
    return 'Draft submitted for human review. Nothing has been sent.';
  }
  requireRole(user.role,'owner','admin','reviewer');
  const execute=data.action==='execute';
  if(execute) {
    requireRole(user.role,'owner','admin');
    await limit('connector-execute:'+tenantId,10);
    await limit('connector-daily:'+tenantId,200,86400);
  }
  const id=data.id,kind=actionKind;
  const expected=execute?['approved']:data.action==='reject'?['pending','approved']:['pending'];
  const status=execute?'executing':data.action==='approve'?'approved':'rejected';
  const stale=()=>new RequestError('This action changed, expired or is no longer available. Refresh and review it again.',409);
  // Claim once inside a short transaction. External calls happen only after commit.
  const {linked,draft}=await db.$transaction(async tx=>{
    const change=await tx.job.updateMany({
      where:{id,tenantId,kind,status:{in:expected},dueAt:{gt:new Date()}},data:{status},
    });
    if(!change.count) throw stale();
    const row=await tx.job.findFirstOrThrow({where:{id,tenantId,kind}});
    const ticket=openConnector<Ticket>(row.payload,tenantId,id);
    const provider=ticket.draft.provider;
    const settings=await tx.job.findFirst({where:{tenantId,kind:configKind,key:configKey(provider)}});
    const linked=resolveConfig(user,provider,settings?.payload);
    if(status!=='rejected' && linked?.config.revision!==ticket.revision) throw stale();
    await tx.record.create({data:audit(user,provider,status,id)});
    return {linked,draft:ticket.draft};
  });
  if(!execute) return status==='approved'?'Approved. An owner or admin can now execute this action.':'Action rejected.';
  if(!linked) throw stale();
  let outcome:string;
  try {
    outcome=await executeAction(linked.config.credential,linked.target,draft,id,send);
  } catch (error) {
    const conflict=error instanceof RequestError && [400,409].includes(error.status);
    const problem=conflict?'time unavailable':'unconfirmed';
    await db.$transaction([
      db.job.updateMany({where:{tenantId,id,kind,status:'executing'},data:{status:problem}}),
      db.record.create({data:audit(user,draft.provider,problem,id)}),
    ]);
    if (conflict) throw error;
    throw new RequestError('Action unconfirmed. Check the provider before submitting a new request.',502);
  }
  await db.$transaction([
    db.job.updateMany({where:{tenantId,id,kind,status:'executing'},data:{status:outcome}}),
    db.record.create({data:audit(user,draft.provider,outcome,id)}),
  ]);
  return providerNames[draft.provider]+' · '+outcome;
}
