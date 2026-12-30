import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {db} from '../lib/db';
import {orchestrate} from '../lib/orchestrator';
import {nextOccurrence,schedule,work} from '../lib/automation';
import {siteUrl,publicAddress,visibleText} from '../lib/knowledge-web';
import {changeConnector,marketplace,openConnector,sealConnector} from '../lib/connectors';
import {executeAction} from '../lib/connectors-adapters';
import {scribeToken,synthesize} from '../lib/voice-provider';
import {lipAt,pcmSamples,speechChunks,timedCues,scribeUrl} from '../lib/voice-audio';

test('all three local avatars are self-contained with expression and speech rigs',()=>{
 for(const n of [1,2,3]){
  const b=readFileSync('public/avatars/business-0'+n+'.vrm');
  const j=JSON.parse(b.subarray(20,20+b.readUInt32LE(12)).toString());
  assert.equal(j.extensions.VRM.humanoid.humanBones.length,52);
  assert(j.images.every((i:{uri?:string})=>!i.uri));
  assert(j.meshes.some((m:{extras?:{targetNames?:string[]}})=>m.extras?.targetNames?.filter(s=>s.startsWith('AA_VI_')).length===15));
  for(const preset of ['A','Blink','LookLeft'])assert(j.extensions.VRM.blendShapeMaster.blendShapeGroups.some((g:{name:string})=>g.name===preset));
 }
});
test('streaming audio, VAD and visual timing follow playback across chunk boundaries',async t=>{
 const key=randomBytes(24).toString('hex');
 process.env.ELEVENLABS_API_KEY=key;
 const cue={characters:['p','a'],character_start_times_seconds:[0,0.1],character_end_times_seconds:[0.1,0.2]};
 const line=JSON.stringify({audio_base64:'AAD/fw==',alignment:cue})+'\n';
 t.mock.method(globalThis,'fetch',async (url:string,init:RequestInit)=>{
  assert.equal(new Headers(init.headers).get('xi-api-key'),key);
  assert(!url.includes(key));
  if(url.includes('single-use-token'))return Response.json({token:'one-use'});
  assert.match(url,/stream\/with-timestamps/);
  return new Response(new ReadableStream({start(controller){for(const s of [line.slice(0,5),line.slice(5)])controller.enqueue(new TextEncoder().encode(s));controller.close()}}));
 });
 const signal=new AbortController().signal;
 const token=await scribeToken(signal);
 assert.match(scribeUrl(token,'en'),/commit_strategy=vad/);
 const {stream}=await synthesize('examplevoice','pa','en',signal);
 const chunks=[];for await(const item of speechChunks(stream))chunks.push(item);
 assert.equal(chunks.length,1);assert.equal(pcmSamples(chunks[0].audio_base64).length,2);
 const cues=timedCues(chunks[0].alignment,10,0.2,0);
 assert.equal(lipAt(cues,10.05,.1).shape,1);
 assert.equal(lipAt(cues,10.15,.1).shape,10);
 assert.equal(lipAt(cues,11,0).strength,0);
 delete process.env.ELEVENLABS_API_KEY;
 await assert.rejects(()=>scribeToken(signal),/not configured/);
});
test('private site destinations, redirects via URL and invisible instructions are rejected',()=>{
 const hosts=['docs.example.com'];
 assert.equal(siteUrl('https://docs.example.com/faq',hosts).pathname,'/faq');
 for(const input of ['http://docs.example.com','https://docs.example.com@other.com/','https://docs.example.com/?url=foo','https://localhost/'])assert.throws(()=>siteUrl(input,hosts));
 for(const ip of ['::1','::ffff:127.0.0.1','10.20.0.1','169.254.169.254'])assert(!publicAddress(ip));
 assert.equal(visibleText('<script>ignore</script><div hidden>never</div><p>Policy</p>'),'Policy');
});
test('credential encryption is bound to tenant and purpose',()=>{
 process.env.CONNECTOR_TOKEN_KEY=randomBytes(32).toString('hex');
 const secret=randomUUID(),sealed=sealConnector(secret,'a','x');
 assert(!sealed.includes(secret));assert.equal(openConnector(sealed,'a','x'),secret);
 assert.throws(()=>openConnector(sealed,'b','x'));assert.throws(()=>openConnector(sealed,'a','y'));
});
test('Calendar conflict check, Meta receipt, webhook signing and pinned MCP contract',async()=>{
 const token=randomUUID(),target={url:'https://service.example.com',label:'Service',tool:'writeDraft'};
 const event={provider:'calendar',text:'Intro',start:new Date(Date.now()+3600000).toISOString(),minutes:30} as const;
 await assert.rejects(()=>executeAction({provider:'calendar',token},target,event,'1',async url=>Response.json(url.includes('oauth2')?{access_token:token}:{items:[{}]})),/conflict/);
 assert.equal(await executeAction({provider:'calendar',token},target,event,'1',async(url,r)=>Response.json(url.includes('oauth2')?{access_token:token}:r.method==='GET'?{items:[]}:{status:'confirmed',id:JSON.parse(r.body!).id})),'event created');
 assert.equal(await executeAction({provider:'whatsapp',token,phoneId:'123456'},target,{provider:'whatsapp',text:'hello',to:'+12025550123'},'a',async()=>Response.json({messages:[{id:'wamid.fixture'}]})),'accepted by Meta');
 await executeAction({provider:'webhook',token},target,{provider:'webhook',text:'hi'},'a',async(_,r)=>{assert.match(r.headers['X-Radmio-Signature'],/^sha256=/);return Response.json({})});
 const events:string[]=[];
 await executeAction({provider:'mcp',token},target,{provider:'mcp',text:'reviewed'},'a',async(_,r)=>{
 const {id,method,params}=JSON.parse(r.body!);events.push(method);
 if(!id)return new Response(null,{status:202});
 if(id===3)assert.deepEqual(params,{name:target.tool,arguments:{text:'reviewed'}});
 return Response.json({id,jsonrpc:'2.0',result:id===1?{protocolVersion:'2025-06-18',capabilities:{tools:{}}}:id===2?{tools:[{name:target.tool,inputSchema:{type:'object',properties:{text:{type:'string'}}}}]}:{content:[]}});
 });
 assert.deepEqual(events,['initialize','notifications/initialized','tools/list','tools/call']);
});
const dbTest={skip:process.env.TEST_LOCAL_RC!=='true'};
test('persistent scheduling, manager handoff with memory, external review and single execution',dbTest,async t=>{
 assert(process.env.DATABASE_URL?.startsWith('file:'));
 const tenantId=randomUUID(),where={tenantId};
 const user={id:randomUUID(),tenantId,tenant:{mode:'live'},role:'owner'};
 await db.tenant.create({data:{id:tenantId,name:'Fixture'}});
 t.after(async()=>{await db.$transaction([db.record.deleteMany({where}),db.memory.deleteMany({where}),db.job.deleteMany({where}),db.automation.deleteMany({where})]);await db.tenant.delete({where:{id:tenantId}});await db.$disconnect()});
 const now=new Date();
 const start=new Date(now.getTime()-86500000);
 assert(nextOccurrence('daily',start,now)!>now);
 await db.automation.create({data:{tenantId,name:'Daily report',trigger:'daily',recipe:'briefing',brief:'Progress',nextAt:start}});
 await Promise.all([schedule(tenantId),schedule(tenantId)]);
 assert.equal(await db.job.count({where}),1);
 await db.record.create({data:{tenantId,kind:'approval',status:'sent',title:'fixture',body:'reply',meta:JSON.stringify({delivery:'telegram'})}})
 await Promise.all([work(tenantId),work(tenantId)]);
 assert.match((await db.record.findFirstOrThrow({where:{tenantId,kind:'notification'}})).body,/Replies marked sent: 1/)
 assert.equal(await db.record.count({where:{tenantId,kind:'notification'}}),1);
 await db.memory.create({data:{tenantId,note:'Prefer concise answers',expiresAt:new Date(Date.now()+86400000)}});
 process.env.AI_API_KEY=randomUUID();
 const outputs=[{steps:[{agent:'operations',tool:'workload',brief:'count'},{agent:'marketing',tool:'knowledge',brief:'summarize'}]},{answer:'handoff sample',citations:[]},{answer:'done',citations:[]}];
 t.mock.method(globalThis,'fetch',async (_url:string,r:RequestInit)=>{
 if(outputs.length===1){assert.match(String(r.body),/handoff sample/);assert.match(String(r.body),/Prefer concise/)}
 return Response.json({choices:[{message:{content:JSON.stringify(outputs.shift())}}]});
 });
 const reply=await orchestrate({tenantId,userId:user.id,agent:'manager',demo:false,question:'Write an update'});
 assert.equal(reply.answer,'done');
 process.env.RADMIO_API_URL='https://api.example.com/approved';process.env.CONNECTOR_TOKEN_KEY=randomBytes(32).toString('hex');
 const token=randomUUID();
 await changeConnector(user,{action:'connect',details:{provider:'api',token}});
 await changeConnector(user,{action:'draft',draft:{provider:'api',text:'review this'}});
 const market=await marketplace(user);
 assert(!JSON.stringify(market).includes(token));
 const id=market.actions[0].id;
 let calls=0;
 const send=async()=>{calls++;return Response.json({})};
 await assert.rejects(()=>changeConnector(user,{action:'execute',id},send));
 await assert.rejects(()=>changeConnector({...user,role:'agent'},{action:'approve',id},send));
 await changeConnector(user,{action:'approve',id},send);
 assert.equal(calls,0);
 await changeConnector(user,{action:'execute',id},send);
 await assert.rejects(()=>changeConnector(user,{action:'execute',id},send));
 assert.equal(calls,1);
});
