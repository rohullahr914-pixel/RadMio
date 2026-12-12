import { test } from 'node:test';
import assert from 'node:assert/strict';
import { draftResponse, aiConfig } from '../lib/ai';
test('Groq configuration, server request, and sanitized failures',async()=>{
 const saved={groq:process.env.GROQ_API_KEY,ai:process.env.AI_API_KEY,base:process.env.AI_BASE_URL};
 try{
 process.env.GROQ_API_KEY='test-secret'; delete process.env.AI_API_KEY; delete process.env.AI_BASE_URL;
 assert.equal(aiConfig().name,'Groq');
 const response=await draftResponse('Growth pricing?', [{title:'Plans',body:'$299 per month.'}],(async(url,init)=>{
 assert.equal(url,'https://api.groq.com/openai/v1/chat/completions');
 assert.equal((init?.headers as Record<string,string>).Authorization,'Bearer test-secret');
 const payload=JSON.parse(init!.body as string);assert.match(payload.messages[1].content,/299/);assert.equal(payload.temperature,0.1);
 return Response.json({choices:[{message:{content:'The Growth plan is $299 per month.'}}]});
 }) as typeof fetch);
 assert.match(response.provider,/live AI/);assert.match(response.response,/299/);
 await assert.rejects(()=>draftResponse('Hi',[],(async()=>new Response('sensitive upstream details',{status:401})) as typeof fetch),/key was rejected/);
 await assert.rejects(()=>draftResponse('Hi',[],(async()=>new Response('',{status:429})) as typeof fetch),/rate limit/);
 await assert.rejects(()=>draftResponse('Hi',[],(async()=>Response.json({choices:[]})) as typeof fetch),/empty response/);
 delete process.env.GROQ_API_KEY;delete process.env.AI_API_KEY;
 assert.equal((await draftResponse('Unknown',[])).provider,'Demo template');
 }finally{for(const [key,value] of Object.entries({GROQ_API_KEY:saved.groq,AI_API_KEY:saved.ai,AI_BASE_URL:saved.base})){if(value===undefined)delete process.env[key];else process.env[key]=value;}}
});
