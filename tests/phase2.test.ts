import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID,createHmac} from 'node:crypto'
import {NextRequest} from 'next/server'
import {db} from '../lib/db'
import {identity,getLink} from '../lib/channels'
import {sealConnector} from '../lib/connectors'
import {POST} from '../app/api/incoming/route'
import {runNext} from '../lib/beta-workflow'
import {extract} from '../lib/beta-knowledge'
test('JSON indexing and offline OCR boundary',async()=>{
 assert.match(await extract(new File(['{"sku":"AB12"}'],'a.json')),/AB12/)
 await assert.rejects(()=>extract(new File(['abc'],'img.png')),/OCR/)
})
test('signed WhatsApp inbound is tenant bound, deduplicated and enters inventory and CRM workflow',{skip:process.env.TEST_LOCAL_RC!=='true'},async t=>{
 assert(process.env.DATABASE_URL?.startsWith('file:'))
 const tenantId=randomUUID(),where={tenantId},account=String(Date.now()),key='channel:whatsapp'
 process.env.CONNECTOR_TOKEN_KEY=randomBytes(32).toString('hex')
 const secret=process.env.META_APP_SECRET=randomUUID()
 process.env.GROQ_API_KEY=randomUUID()
 const token=randomUUID()
 const payload=sealConnector({account,channel:'whatsapp',token},tenantId,key)
 assert(!payload.includes(token))
 await db.tenant.create({data:{id:tenantId,name:'Test',jobs:{create:[{id:identity('whatsapp',account),kind:'channel',key,payload,status:'verified'},{kind:'catalog',key:'sku:AB12',payload:JSON.stringify({sku:'AB12',name:'Sample',price:'13.45',stock:'2'}),status:'completed'}]}}})
 t.after(async()=>{await db.job.deleteMany({where});await db.record.deleteMany({where});await db.tenant.delete({where:{id:tenantId}});await db.$disconnect()})
 assert.equal((await getLink(tenantId,'whatsapp'))?.token,token)
 assert.equal(await getLink('different','whatsapp'),undefined)
 const body=JSON.stringify({object:'whatsapp_business_account',entry:[{changes:[{value:{metadata:{phone_number_id:account},messages:[{id:'abc',from:'1234',timestamp:Math.floor(Date.now()/1000),text:{body:'Price of AB12?'}}]}}]}]})
 const send=(s:string)=>POST(new NextRequest('https://example.com/api/incoming',{method:'POST',body,headers:{'x-hub-signature-256':'sha256='+createHmac('sha256',s).update(body).digest('hex')}}))
 assert.equal((await send('invalid')).status,403)
 for(let i=0;i<2;i++)assert.equal((await send(secret)).status,200)
 assert.equal(await db.job.count({where:{tenantId,kind:'inquiry'}}),1)
 t.mock.method(globalThis,'fetch',async(_url:string,opts:RequestInit)=>{
 const data=JSON.parse(JSON.parse(String(opts.body)).messages[1].content)
 assert.match(data.sources[0].body,/13.45/)
 return Response.json({choices:[{message:{content:JSON.stringify({reply:'USD 13.45',score:60,dueHours:12,followUp:'Confirm quantity',citations:[data.sources[0].id],intent:'sales'})}}]})
 })
 await runNext(tenantId)
 for(const kind of ['lead','task','inquiry','approval'])assert.equal(await db.record.count({where:{tenantId,kind}}),1)
 assert.equal((await db.record.findFirstOrThrow({where:{tenantId,kind:'approval'}})).status,'pending')
})

import {planPost,publish} from '../lib/publish'
test('public post requires approval, claims once and stores provider receipt',{skip:process.env.TEST_LOCAL_RC!=='true'},async t=>{
 assert(process.env.DATABASE_URL?.startsWith('file:'))
 process.env.CONNECTOR_TOKEN_KEY=randomBytes(32).toString('hex')
 const tenantId=randomUUID(),where={tenantId},account='123456',key='channel:x',id=randomUUID()
 const payload=sealConnector({account,channel:'x',token:randomUUID(),secret:randomUUID()},tenantId,key)
 await db.tenant.create({data:{id:tenantId,name:'Studio',jobs:{create:[{kind:'channel',key,payload,status:'verified'},{id,kind:'post',key:'draft',payload:JSON.stringify({text:'Test'}),status:'draft'}]}}})
 t.after(async()=>{await db.job.deleteMany({where});await db.record.deleteMany({where});await db.tenant.delete({where:{id:tenantId}});await db.$disconnect()})
 const plan=()=>planPost(tenantId,'owner',id,new Date(),account,'x')
 await assert.rejects(plan,/Approve/)
 await db.job.update({where:{id},data:{status:'approved'}})
 await plan()
 let calls=0
 const run=()=>publish(async(url,_token,body)=>{assert.equal(url,'https://api.x.com/2/tweets');assert.deepEqual(body,{text:'Test'});calls++;return {data:{id:'receipt'}}},async()=>{throw Error('Unexpected network')},tenantId)
 await Promise.all([run(),run()])
 const post=await db.job.findUniqueOrThrow({where:{id}})
 assert.equal(calls,1)
 assert.equal(post.status,'published')
 assert.equal(JSON.parse(post.payload).publicationId,'receipt')
})

import {searchSources} from '../lib/research'
test('news watch requires live evidence and sends only the supplied query', async t=>{
 process.env.TAVILY_API_KEY=randomUUID()
 let results:unknown[]=[]
 t.mock.method(globalThis,'fetch',async(_url:string,opts:RequestInit)=>{
 assert.deepEqual(JSON.parse(String(opts.body)),{query:'industry',topic:'news',max_results:5})
 return Response.json({results})
 })
 await assert.rejects(()=>searchSources('industry',true),/No sources/)
 results=[{title:'Source',url:'https://example.com/news',content:'Excerpt'}]
 assert.deepEqual(await searchSources('industry',true),results)
})
