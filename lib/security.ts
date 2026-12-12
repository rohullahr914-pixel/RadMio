import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
export function sameOrigin(req:Request) { try { const origin=new URL(req.headers.get('origin')||'');return origin.host===req.headers.get('host')&&['http:','https:'].includes(origin.protocol); } catch { return false; } }
export function hash(password:string) { const salt=randomBytes(16).toString('hex'); return salt+':'+scryptSync(password,salt,64).toString('hex'); }
export function verify(password:string,stored:string) { const [salt,key]=stored.split(':'); if(!salt||!key) return false; const a=Buffer.from(key,'hex'),b=scryptSync(password,salt,64); return a.length===b.length&&timingSafeEqual(a,b); }
export function rank(query:string,docs:{id:string,title:string,body:string}[]) { const words=[...new Set(query.toLowerCase().match(/[a-z]{3,}/g)||[])]; return docs.map(d=>({...d,score:words.filter(w=>(d.title+' '+d.body).toLowerCase().includes(w)).length})).filter(d=>d.score>0).sort((a,b)=>b.score-a.score).slice(0,3); }
