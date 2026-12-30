import {DatabaseSync} from 'node:sqlite'
import {createHash,randomBytes} from 'node:crypto'
import {spawnSync,spawn} from 'node:child_process'
import {get,Agent as createLocalAgent} from 'node:http'
import {once} from 'node:events'
import {setTimeout as wait} from 'node:timers/promises'
import {existsSync} from 'node:fs'
import assert from 'node:assert/strict'
const filename='qa-load-'+randomBytes(6).toString('hex')+'.db'
const env={...process.env,DATABASE_URL:'file:./'+filename,DEMO_MODE:'false',NEXT_TELEMETRY_DISABLED:'1'}
assert(!existsSync('prisma/'+filename))
new DatabaseSync('prisma/'+filename).close()
assert.equal(spawnSync(process.execPath,['node_modules/prisma/build/index.js','db','push','--skip-generate','--schema','prisma/schema.prisma'],{env}).status,0)
const db=new DatabaseSync('prisma/'+filename)
db.exec('BEGIN')
const tenant=db.prepare('INSERT INTO Tenant(id,name) VALUES (?,?)')
const member=db.prepare('INSERT INTO User(id,email,password,tenantId) VALUES (?,?,?,?)')
const session=db.prepare('INSERT INTO Session(id,userId,expiresAt) VALUES (?,?,?)')
const row=db.prepare('INSERT INTO Record(id,tenantId,kind,title,body) VALUES (?,?,\'task\',?,?)')
for(let i=0;i<100;i++){
 const id='org'+i
 tenant.run(id,id)
 for(let j=0;j<10;j++)row.run(id+'-'+j,id,id,'fixture')
}
const users=process.env.QA_EXTENDED==='true'?10000:1000
const keys=Array.from({length:users},(_,i)=>{
 const token=randomBytes(32).toString('hex'),id='qa'+i
 member.run(id,id+'@example.test','disabled','org'+i%100)
 session.run('v2:'+createHash('sha256').update(token).digest('hex'),id,Date.now()+3600000)
 return token
})
db.exec('COMMIT')
console.log(db.prepare("EXPLAIN QUERY PLAN SELECT * FROM Record WHERE tenantId='org0' AND kind IN ('task','lead') ORDER BY createdAt DESC LIMIT 1000").all().map(x=>x.detail))
db.close()
const server=spawn(process.execPath,['--require','./scripts/audit-sample.cjs','node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','3098'],{env,windowsHide:true,stdio:['ignore','pipe','inherit','ipc']})
let last,peak=0
server.on('message',m=>{last=m;peak=Math.max(peak,m.rss)})
const maxSockets=process.env.QA_PACED==='true'?100:1000
const agent=new createLocalAgent({maxSockets,keepAlive:true,maxFreeSockets:32})
const request=i=>new Promise(resolve=>{
 const t=performance.now()
 const end=status=>resolve({ms:performance.now()-t,status})
 const r=get({host:'127.0.0.1',port:3098,path:'/api/workspace',agent,headers:{Cookie:'radmio='+keys[i]}},res=>{
  let raw=''
  res.on('data',x=>raw+=x)
  res.on('error',()=>end('response-error'))
  res.on('end',()=>{
   if(res.statusCode!==200)return end(res.statusCode)
   try{
    const data=JSON.parse(raw),id='org'+i%100
    end(data.tenant.name===id&&data.records.length===10&&data.records.every(x=>x.tenantId===id)?200:'mismatch')
   }catch{end('invalid')}
  })
 })
 r.on('error',e=>end(e.code||'connection-error'))
 r.setTimeout(30000,()=>r.destroy())
})
try{
 await Promise.race([new Promise(resolve=>server.stdout.on('data',b=>{if(String(b).includes('Ready'))resolve()})),once(server,'exit').then(()=>{throw Error('Start failed')})])
 assert.equal((await request(0)).status,200)
 for(const n of [100,1000,...(users===10000?[users]:[]),10]){
  await wait(500)
  const start=last
  peak=0
  const t=performance.now()
  const samples=await Promise.all(Array.from({length:n},(_,i)=>request(i)))
  const elapsed=performance.now()-t
  await wait(150)
  const ms=samples.map(x=>x.ms).sort((a,b)=>a-b)
  const p=q=>Math.round(ms[Math.ceil(q*n)-1])
  const counts={}
  for(const x of samples)counts[x.status]=(counts[x.status]||0)+1
  console.log(JSON.stringify({n,maxSockets,okRps:Math.round(1000*(counts[200]||0)/elapsed),elapsed:Math.round(elapsed),rps:Math.round(1000*n/elapsed),p50:p(.50),p95:p(.95),p99:p(.99),counts,peakRSSMiB:Math.round(peak/1048576),cpuMs:Math.round((last.cpu-start.cpu)/1000)}))
  if(counts.mismatch)throw Error('Tenant mismatch')
 }
}finally{agent.destroy();server.kill()}
