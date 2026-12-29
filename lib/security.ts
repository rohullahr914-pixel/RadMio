import { randomBytes, scrypt, createHash, timingSafeEqual } from 'node:crypto';
export function sameOrigin(req:Request) { try { const origin=new URL(req.headers.get('origin')||'');return origin.host===req.headers.get('host')&&['http:','https:'].includes(origin.protocol); } catch { return false; } }
export function sessionId(token:string){
 return 'v2:'+createHash('sha256').update(token).digest('hex')
}
function derive(password:string,salt:string,legacy=false){
 return new Promise<Buffer>((resolve,reject)=>scrypt(password,salt,64,{N:legacy?16384:131072,r:8,p:1,maxmem:192*1024*1024},(error,value)=>error?reject(error):resolve(value)))
}
export async function hash(password:string){
 const salt=randomBytes(16).toString('hex')
 return 's2:'+salt+':'+(await derive(password,salt)).toString('hex')
}
export async function verify(password:string,stored:string){
 const match=/^(s2:)?([a-f0-9]{32}):([a-f0-9]{128})$/.exec(stored)
 if(!match)return false
 return timingSafeEqual(Buffer.from(match[3],'hex'),await derive(password,match[2],!match[1]))
}
export function rank(query:string,docs:{id:string,title:string,body:string}[]) { const words=[...new Set(query.toLowerCase().match(/[a-z]{3,}/g)||[])]; return docs.map(d=>({...d,score:words.filter(w=>(d.title+' '+d.body).toLowerCase().includes(w)).length})).filter(d=>d.score>0).sort((a,b)=>b.score-a.score).slice(0,3); }
