import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--enable-unsafe-swiftshader']});
const page=await browser.newPage({permissions:['microphone']});
page.setDefaultTimeout(10000);
const capture=[];
try{
 let socket;
 await page.routeWebSocket('wss://api.elevenlabs.io/**',ws=>{
  socket=ws;ws.onMessage(s=>capture.push(JSON.parse(s)));ws.send(JSON.stringify({message_type:'session_started'}));
 });
 await page.route('**/api/crew**',async route=>{
 const r=await route.fetch();
 const data=await r.json();
 await route.fulfill({response:r,json:{...data,voice:true}});
 });
 await page.route('**/api/voice',async route=>{
 const a=route.request().postDataJSON().action;
 if(a==='speak'){
  const bytes=Buffer.alloc(24000*2*4);for(let i=0;i<bytes.length/2;i++)bytes.writeInt16LE(Math.round(Math.sin(i/15)*5500),i*2);
  return route.fulfill({body:JSON.stringify({audio_base64:bytes.toString('base64'),alignment:{characters:['a','o'],character_start_times_seconds:[0,2],character_end_times_seconds:[2,4]}})+'\n',contentType:'application/x-ndjson'})
 }
 await route.fulfill({json:{session:'demo-browser',token:'fixture'}});
 });
 await page.route('**/api/crew',async r=>r.fulfill({json:{turn:{question:'test',channel:'voice',answer:'sample speech',detail:JSON.stringify({route:[],sources:[]}),id:'1',createdAt:new Date()}}}));
 await page.goto(process.env.TEST_URL || 'http://127.0.0.1:3013');
 await page.getByRole('button',{name:'Launch private demo'}).click();
 await page.locator('.sidebar nav').getByText('AI Workforce',{exact:true}).click();
 await page.getByRole('button',{name:'Start voice'}).click();
 const state=async name=>page.locator('.voice-screen[data-state="'+name+'"]').waitFor();
 await state('listening');await page.waitForTimeout(400);assert(capture.some(v=>v.sample_rate===16000));
 await page.getByLabel('Mute microphone').click();await state('muted');await page.getByLabel('Unmute microphone').click();
 socket.send(JSON.stringify({message_type:'committed_transcript',text:'test'}));await state('speaking');
 await page.waitForTimeout(450);socket.send(JSON.stringify({message_type:'partial_transcript',text:'interrupt'}));await state('listening');
 await page.getByRole('button',{name:'End',exact:true}).click();await state('idle');
 console.log('Voice fixture: audio capture, mute, STT, streamed PCM playback, barge-in, end passed.');
} catch(e){console.log((await page.locator('body').innerText()).slice(-900));throw e}finally{await browser.close()}

