import {test} from 'node:test'
import assert from 'node:assert/strict'
const base=process.env.TEST_URL
test('Business approvals, tenant isolation, stock, quotes and duplicate prevention',{skip:!base},async()=>{
async function call(cookie:string,body?:object,status=200){
 const res=await fetch(base+'/api/'+(cookie?'business':'auth'),{method:body?'POST':'GET',headers:{Cookie:cookie,Origin:base!,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined})
 assert.equal(res.status,status)
 return cookie?await res.json():res.headers.get('set-cookie')!.split(';')[0]
}
const a=await call('',{action:'demo'}),b=await call('',{action:'demo'})
const data='sku,name,price,stock\nQ1,Widget,2.05,4'
await call(a,{action:'import',data})
const batch=(await call(a)).rows[0]
const approve={action:'approve',id:batch.id,reject:false}
await call(b,approve,409)
await call(a,approve)
await call(a,approve,409)
await call(a,{action:'import',data},400)
const stock=async()=>(await call(a)).rows.find((r:{kind:string})=>r.kind==='catalog')
const sale={action:'sale',id:(await stock()).id,quantity:2,email:'client@example.org',quote:true,key:crypto.randomUUID()}
await call(a,sale);assert.equal((await stock()).stock,'4')
sale.quote=false;sale.key=crypto.randomUUID()
await call(a,sale);await call(a,sale,409)
assert.equal((await stock()).stock,'2')
assert.equal((await call(a)).rows[0].cents,410)
await call(a,{action:'report',key:crypto.randomUUID(),agent:'marketing',question:'Prepare a campaign'})
const report=(await call(a)).rows.find((r:{kind:string})=>r.kind==='report')
assert(!JSON.stringify(report.facts).includes(sale.email),'marketing snapshot included customer identity')
for(const kind of ['post','website']){
 const key=crypto.randomUUID(),data={action:'save',name:'QA project',text:'Synthetic brief',kind,key}
 await call(a,data)
 await call(a,data,409)
 const row=(await call(a)).rows.find((r:{kind:string})=>r.kind===kind)
 assert.equal(row.text,data.text)
 if(kind==='post'){
 assert.equal(row.status,'pending')
 await call(a,{action:'approve',reject:false,id:row.id})
 await call(a,{action:'schedule',account:'1',platform:'facebook',date:new Date().toISOString(),id:row.id},403)
 }
}
assert.equal((await call(b)).rows.length,0)
})
