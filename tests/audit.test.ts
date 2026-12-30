import {limit,RequestError} from '../lib/beta-access'
import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {db} from '../lib/db'
import {sessionId} from '../lib/security'
import {extract} from '../lib/beta-knowledge'
const base=process.env.TEST_URL||''
const local=/^http:\/\/127\.0\.0\.1:\d+$/.test(base)&&process.env.TEST_LOCAL_RC==='true'&&process.env.DATABASE_URL?.startsWith('file:./')
const call=(path:string,body?:unknown,cookie='',origin=base)=>fetch(base+'/api/'+path,{
 method:body===undefined?'GET':'POST',redirect:'manual',headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json'},
 body:typeof body==='string'?body:JSON.stringify(body)
})
test('anonymous API contracts across all 22 method and route pairs',{skip:!local},async()=>{
 for(const route of ['beta','business','channels','connectors','crew','workspace']){
  for(const data of [undefined,{}])assert.equal((await call(route,data)).status,401,route)
 }
 for(const route of ['knowledge','provider','beta/oauth'])assert.equal((await call(route,{})).status,401,route)
 assert.equal((await call('voice',{})).status,403)
 assert.equal((await call('auth','{')).status,400)
 assert.equal((await call('incoming')).status,403)
 assert.equal((await call('incoming',{})).status,403)
 assert.equal((await call('cron')).status,401)
 const gmail=await call('beta/oauth/callback')
 assert.equal(gmail.status,303)
 assert.match(gmail.headers.get('location')||'',/gmail=failed/)
 assert([303,503].includes((await call('connectors/calendar/callback')).status))
})
test('login, malformed requests, session rotation, expiry and logout',{skip:!local},async()=>{
 const data={email:randomUUID()+'@example.test',company:'Isolated QA',password:randomUUID()}
 const sign=async(action:string,cookie='')=>{
  const r=await call('auth',{...data,action},cookie)
  assert.equal(r.status,200)
  const header=r.headers.get('set-cookie')!
  assert.match(header,/HttpOnly/i)
  return header.split(';')[0]
 }
 const first=await sign('register')
 const next=await sign('login',first)
 assert.notEqual(next,first)
 assert.equal((await call('workspace',undefined,first)).status,401)
 assert.equal((await call('workspace',undefined,next)).status,200)
 assert.equal((await call('crew',{action:'talk',requestId:randomUUID(),channel:'voice',agent:'support',question:'test'},next)).status,403)
 const raw=next.split('=')[1]
 assert.equal(await db.session.count({where:{id:raw}}),0)
 await db.session.update({where:{id:sessionId(raw)},data:{expiresAt:new Date(0)}})
 assert.equal((await call('workspace',undefined,next)).status,401)
 const active=await sign('login')
 for(const route of ['business','workspace','beta','knowledge','crew','channels','connectors']){
  const r=await call(route,'{',active)
  assert([400,403,422].includes(r.status),route+' invalid JSON '+r.status)
  assert.equal((await call(route,{},active,'https://example.invalid')).status,403)
 }
 assert.equal((await call('auth',{action:'logout'},active)).status,200)
 assert.equal((await call('workspace',undefined,active)).status,401)
 const optional=await call('workspace?optional=1')
 assert.equal(optional.status,200)
 assert.equal(await optional.json(),null)
})
test('bad archives, malformed JSON and unsupported uploads are rejected',async()=>{
 for(const name of ['test.docx','test.xlsx','test.json','test.exe'])
  await assert.rejects(extract(new File(['invalid'],name)))
})

test('database-backed limit rejects excess attempts and isolates keys',{skip:!local},async()=>{
 const key=randomUUID()
 await Promise.all([limit(key,2,3600),limit(key,2,3600)])
 await assert.rejects(limit(key,2,3600),e=>e instanceof RequestError&&e.status===429)
 await limit(randomUUID(),2,3600)
})
test('six demo roles persist distinct conversations and return structured results',{skip:!local},async()=>{
 const response=await call('auth',{action:'demo'})
 assert.equal(response.status,200)
 const cookie=response.headers.get('set-cookie')!.split(';')[0]
 for(const agent of ['manager','support','sales','operations','marketing','receptionist']){
  const r=await call('crew',{action:'talk',agent,question:'What is the Growth onboarding policy?',requestId:randomUUID(),channel:'text'},cookie)
  assert.equal(r.status,200)
  const {turn}=await r.json()
  assert.equal(turn.agent,agent)
  assert(turn.answer.length>0)
  assert(JSON.parse(turn.detail).route.length>=1)
  const history=await (await call('crew?agent='+agent,undefined,cookie)).json()
  assert.deepEqual(history.history.map((x:{id:string})=>x.id),[turn.id])
 }
})
