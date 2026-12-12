import { test } from 'node:test';
import assert from 'node:assert/strict';
const base=process.env.TEST_URL;
test('workflow, tenant isolation, approval, task and origin controls',{skip:!base},async()=>{
 async function request(path:string,body?:object,cookie=''){const r=await fetch(base+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',Origin:base!,Cookie:cookie},body:body?JSON.stringify(body):undefined});return {r,json:await r.json()};}
 assert.equal((await request('/api/workspace')).r.status,401);
 const a=await request('/api/auth',{action:'demo'});assert.equal(a.r.status,200);const ca=a.r.headers.get('set-cookie')!.split(';')[0];
 const b=await request('/api/auth',{action:'demo'});const cb=b.r.headers.get('set-cookie')!.split(';')[0];
 assert.equal((await request('/api/workspace',{action:'inquiry',email:'test@example.com',body:'Growth plan pricing and onboarding'},ca)).r.status,200);
 const state=(await request('/api/workspace',undefined,ca)).json;
 for(const kind of ['inquiry','lead','task','approval','audit'])assert(state.records.some((r:any)=>r.kind===kind));
 const approval=state.records.find((r:any)=>r.kind==='approval');assert.match(approval.body,/299/);assert(JSON.parse(approval.meta).sources.length);
 assert.equal((await request('/api/workspace',{action:'complete',id:approval.id},ca)).r.status,400);
 assert.equal((await request('/api/workspace',{action:'approve',id:approval.id},cb)).r.status,400);
 assert.equal((await request('/api/workspace',undefined,cb)).json.records.filter((r:any)=>r.kind==='inquiry').length,0);
 assert.equal((await request('/api/workspace',{action:'approve',id:approval.id},ca)).r.status,200);
 assert.equal((await request('/api/workspace',{action:'approve',id:approval.id},ca)).r.status,400);
 const task=state.records.find((r:any)=>r.kind==='task');assert.equal((await request('/api/workspace',{action:'complete',id:task.id},ca)).r.status,200);
 const persisted=(await request('/api/workspace',undefined,ca)).json.records;assert(persisted.some((r:any)=>r.status==='demo delivered'));assert(persisted.some((r:any)=>r.id===task.id&&r.status==='completed'));
 const csrf=await fetch(base+'/api/workspace',{method:'POST',headers:{Origin:'https://evil.example',Cookie:ca,'Content-Type':'application/json'},body:JSON.stringify({action:'task',title:'bad',body:'bad'})});assert.equal(csrf.status,403);
 await request('/api/auth',{action:'logout'},ca);assert.equal((await request('/api/workspace',undefined,ca)).r.status,401);
 const email=`owner-${Date.now()}@example.test`,password='A-long-test-password';
 const registered=await request('/api/auth',{action:'register',email,password,company:'Isolated Co'});assert.equal(registered.r.status,200);
 const login=await request('/api/auth',{action:'login',email,password});assert.equal(login.r.status,200);
 const ownerCookie=login.r.headers.get('set-cookie')!.split(';')[0];
 assert.equal((await request('/api/workspace',undefined,ownerCookie)).json.tenant.name,'Isolated Co');
 assert.equal((await request('/api/auth',{action:'login',email,password:'wrong-password'})).r.status,400);
});
