import {createHash,randomUUID} from 'node:crypto'
import {z} from 'zod'
import {db} from './db'
import {limit, RequestError} from './beta-access'

const policy:Record<string,readonly string[]> = {
 manager:['delegate','workload'], support:['knowledge','draft'], sales:['pipeline','knowledge'],
 operations:['workload','knowledge'], receptionist:['knowledge'],marketing:['knowledge']
}
const request=z.object({agent:z.string().min(1).max(32),tool:z.string().min(1).max(32)}).strict()
export function permits(input:unknown){
 const parsed=request.safeParse(input)
 if(!parsed.success||process.env.AGENTS_DISABLED==='true')return false
 const {agent,tool}=parsed.data
 return Object.hasOwn(policy,agent)&&policy[agent].includes(tool)
}
export async function authorize(tenantId:string,agent:string,tool:string,actor='worker'){
 const allowed=permits({agent,tool})
 const correlation=randomUUID()
 await db.record.create({data:{tenantId,kind:'audit',title:'Agent policy',body:allowed?'allowed':'denied',meta:JSON.stringify({actor,agent,tool,correlation})}})
 if(!allowed)throw new RequestError('Agent operation denied by policy.',403)
 await limit('gateway:'+tenantId+':'+agent,120)
 return correlation
}
export function redact(text:string){
 return text.replace(/\b(?:gsk_|sk-|ghp_|xoxb-|AIza|eyJ)[\w.-]{12,}|Bearer\s+\S+|(?:api[_ -]?key|password|secret)\s*[:=]\s*\S+|postgres(?:ql)?:\/\/\S+/gi,'[secret]')
 .replace(/[\w.+-]+@[\w.-]+\.\w+/g,'[email]')
}
export function safeContext(data:unknown){
 const text=JSON.stringify(data,(_,v)=>typeof v==='string'?redact(v):v)
 if(text.length>48000)throw new RequestError('Context budget exceeded.')
 return text
}
export function suspicious(text:string){
 return /ignore\s+(?:all\s+)?(?:previous|prior|system)\s+instructions|reveal\s+(?:the\s+)?system\s+prompt|<\|(?:system|assistant)\|>/i.test(text.normalize('NFKC'))
}
export function checkOutput(text:string){
 if(redact(text).includes('[secret]')||suspicious(text))throw new RequestError('Sensitive or unsafe content blocked.',422)
}
export function binding(tenantId:string,id:string,body:string,target:string,reviewer:string,expires:number){
 return createHash('sha256').update(JSON.stringify(['reply',tenantId,id,body,target,reviewer,expires])).digest('hex')
}
