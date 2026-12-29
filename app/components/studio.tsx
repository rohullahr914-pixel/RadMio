'use client';
import {useState,useEffect,useRef,type FormEvent} from 'react';
import {Brain,ChartNoAxesCombined,Headphones,Workflow,CalendarDays,Megaphone,ArrowUp,ChevronRight,Settings2,BookOpen,Trash2,ArrowUpRight} from 'lucide-react';
import {agents,roles,triggerNames,recipeNames,type Agent,type Profile} from '../../lib/roster';
import type {metrics} from '../../lib/metrics';
import {VoiceStage} from './voice-stage';
import './studio.css';

type Turn={id:string;question:string;answer:string;channel:string;detail:string;createdAt:string;expiresAt:string};
type Crew={role:string;team:Profile[];history:Turn[];memories:{id:string;note:string;customer?:string;expiresAt:string}[];voice:boolean;avatars:string[]};
type Flows={role:string;rules:{id:string;name:string;active:boolean;trigger:keyof typeof triggerNames;recipe:keyof typeof recipeNames;nextAt?:string}[];jobs:{id:string;key:string;attempts:number;status:string;error?:string;createdAt:string;dueAt:string}[];notes:{id:string;title:string;body:string;status:string;createdAt:string}[];scheduler:boolean};
type Props={reload:()=>Promise<void>;prepare:(text:string)=>void};
const icons=[Brain,ChartNoAxesCombined,Headphones,Workflow,CalendarDays,Megaphone];
async function api<T>(query:string,data?:object,signal?:AbortSignal):Promise<T>{
 const res=await fetch('/api/crew'+query,{method:data?'POST':'GET',cache:'no-store',signal,headers:{'Content-Type':'application/json'},body:data?JSON.stringify(data):undefined});
 const value=await res.json().catch(()=>null);
 if(!value||!res.ok)throw Error(value?.error||'Unable to load your workspace.');
 return value;
}
function usePanel<T>(query:string,poll=false){
 const [data,set]=useState<T>(),[error,fail]=useState(''),[busy,start]=useState(false),[notice,say]=useState('');
 useEffect(()=>{
  const controller=new AbortController();
  const read=()=>api<T>(query,undefined,controller.signal).then(set).catch(e=>{if(!controller.signal.aborted)fail(e.message)});
  read();const timer=poll?setInterval(()=>{if(!document.hidden)read()},10000):undefined;
  return ()=>{controller.abort();clearInterval(timer)};
 },[query,poll]);
 async function act(body:object,msg='Saved.',reload?:()=>Promise<void>){
  start(true);fail('');say('');
  try{await api('',body);set(await api<T>(query));say(msg);await reload?.();return true}
  catch(e){fail((e as Error).message);return false}finally{start(false)}
 }
 const status=error?<p className="error" role="alert">{error}</p>:!data?<p role="status">Loading…</p>:notice?<small role="status">{notice}</small>:null;
 return {data,set,fail,busy,act,status};
}
const fields=(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();return Object.fromEntries(new FormData(e.currentTarget)) as Record<string,string>};
function Answer({turn,prepare}:{turn:Turn;prepare:Props['prepare']}){
 const detail=JSON.parse(turn.detail) as {route:{agent:Agent;tool:string}[];sources:{id:string;title:string;quote:string;section?:number}[];provider:string;customer?:string};
 return <div className="rm-turn"><div dir="auto" className="rm-question">{turn.question}</div><small>{turn.channel} · {new Date(turn.createdAt).toLocaleString()} {detail.customer}</small><p dir="auto">{turn.answer}</p>
 <small>{detail.provider} · {detail.route.map(r=>roles[r.agent].name+' / '+r.tool).join(' → ')}</small>
 {detail.sources.map(s=><details key={s.id}><summary><BookOpen size={13}/> {s.title} {s.section?'· §'+s.section:''}</summary><p dir="auto">{s.quote}</p></details>)}
 <button type="button" className="rm-link" onClick={()=>prepare(turn.answer)}>Prepare external action <ArrowUpRight size={13}/></button></div>
}
export function Studio(props:Props){
 const [agent,pick]=useState<Agent>('manager'),[state,indicate]=useState('idle');
 return <div className="rm-studio"><div className="rm-team">{agents.map((a,i)=>{const Icon=icons[i];return <button key={a} aria-pressed={agent===a} onClick={()=>{pick(a);indicate('idle')}}><Icon size={19}/><span>{roles[a].name}<small>{a===agent?state:'Select'}</small></span></button>})}</div>
 <Conversation key={agent} agent={agent} indicate={indicate} {...props}/></div>
}
function Conversation({agent,indicate,prepare,reload}:Props&{agent:Agent;indicate:(s:string)=>void}){
 const {data,set,fail,busy,act,status}=usePanel<Crew>('?agent='+agent);
 const [text,write]=useState(''),[customer,focus]=useState(''),[days,retain]=useState(30),[pending,show]=useState('');
 const transcript=useRef<HTMLDivElement>(null),ongoing=useRef<AbortController|null>(null);
 useEffect(()=>()=>ongoing.current?.abort(),[]);
 useEffect(()=>{const el=transcript.current;if(el)el.scrollTop=el.scrollHeight},[data?.history.length,pending]);
 if(!data)return <section className="panel">{status}</section>;
 const admin=['owner','admin'].includes(data.role);
 const profile=data.team.find(t=>t.agent===agent)!;
 async function talk(question:string,signal?:AbortSignal){
  ongoing.current?.abort();
  const controller=new AbortController();ongoing.current=controller;
  const cancel=signal?AbortSignal.any([controller.signal,signal]):controller.signal;
  fail('');show(question);
  try{
   const {turn}=await api<{turn:Turn}>('',{action:'talk',agent,question,requestId:crypto.randomUUID(),channel:signal?'voice':'text',customer:customer.trim()||undefined,days},cancel);
   if(!cancel.aborted)set(old=>old&&({...old,history:[...old.history,turn]}));
   return turn.answer;
  }catch(e){if(!cancel.aborted)fail((e as Error).message);throw e}
  finally{if(controller===ongoing.current)show('')}
 }
 return <><div className="rm-grid">
 <section className="panel rm-profile"><VoiceStage {...profile} enabled={data.voice} busy={!!pending} onMessage={talk} onState={indicate}/>
 <h2>AI {roles[agent].name}</h2><p>{roles[agent].scope}</p>
 {admin&&<details><summary><Settings2 size={15}/> Voice and avatar</summary><form key={agent} onSubmit={e=>{const form=fields(e);void act({action:'profile',agent,...form},'Profile updated.')}}>
 <label>3D character<select defaultValue={profile.avatar} name="avatar"><option value="">Monogram</option>{data.avatars.map((v,i)=><option value={v} key={v}>{['Business Male 01','Business Male 02','Business Female 01'][i]||v}</option>)}</select></label>
 <label>ElevenLabs voice ID<input name="voiceId" required pattern="[A-Za-z0-9_\-]{8,48}" defaultValue={profile.voiceId}/></label><button disabled={busy} className="secondary">Save profile</button></form></details>}
 </section>
 <section className="panel rm-chat"><div className="rm-head"><h2>Conversation</h2><details><summary>Context <ChevronRight size={15}/></summary><label>Customer context<input type="email" placeholder="Optional email" value={customer} onChange={e=>focus(e.target.value)}/></label><label>Keep new messages<select value={days} onChange={e=>retain(+e.target.value)}>{[1,7,30,90].map(n=><option value={n} key={n}>{n} days</option>)}</select></label>
 <button className="secondary" disabled={busy||!!pending} onClick={()=>{if(confirm('Delete all your conversations with this agent?'))void act({action:'clear',agent},'History cleared.')}}><Trash2 size={14}/> Clear history</button></details></div>
 <div className="rm-thread" aria-live="polite" ref={transcript}>
 {!data.history.length&&!pending&&<div className="rm-welcome"><span className="eyebrow">ASK YOUR {roles[agent].name.toUpperCase()}</span><h2>What can I help with?</h2><button onClick={()=>write(roles[agent].starter)}>{roles[agent].starter} <ArrowUpRight size={16}/></button></div>}
 {data.history.map(t=><Answer key={t.id} turn={t} prepare={prepare}/>)}
 {pending&&<div role="status"><div className="rm-question" dir="auto">{pending}</div><small>{agent==='manager'?'Coordinating specialists…':'Working…'}</small></div>}
 </div>
 {status}
 <form className="rm-compose" onSubmit={async e=>{e.preventDefault();if(!pending&&text.trim()){const q=text.trim();write('');try{await talk(q)}catch{write(q)}}}}>
 <textarea aria-label="Message agent" value={text} onChange={e=>write(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();e.currentTarget.form?.requestSubmit()}}} placeholder={'Message '+roles[agent].name+'…'} required maxLength={3000}/>
 <button className="primary" aria-label="Send message" disabled={!text.trim()||!!pending}><ArrowUp size={19}/></button></form>
 <small>Private history · {days} days for new messages. External actions require review.</small></section></div>
 <details className="panel rm-memory"><summary><Brain size={18}/> Shared memory · {data.memories.length}</summary>
 <p>Active notes are available to all six agents. Customer preferences apply when the same email is selected.</p>
 {admin&&<form onSubmit={async e=>{const el=e.currentTarget,f=fields(e);if(await act({action:'remember',customer:f.customer||undefined,note:f.note,days:+f.days},'Memory saved.',reload))el.reset()}}>
 <label>Note<input required maxLength={600} name="note" placeholder="Use concise introductions"/></label>
 <label>Customer email<input type="email" name="customer" placeholder="Leave blank for team notes"/></label>
 <label>Days to keep<input name="days" type="number" min="1" max="365" defaultValue="90" required/></label>
 <button disabled={busy} className="primary">Add note</button></form>}
 {data.memories.map(m=><div className="rm-row" key={m.id}><div><b>{m.customer||'Organization'}</b><p>{m.note}</p><small>Expires {new Date(m.expiresAt).toLocaleDateString()}</small></div>{admin&&<button className="secondary" disabled={busy} onClick={()=>void act({action:'forget',id:m.id},'Memory deleted.')} >Delete</button>}</div>)}
 </details></>
}
export function Workflows({reload,prepare}:Props){
 const {data,status,busy,act}=usePanel<Flows>('?tab=flows',true);
 if(!data)return status;
 const admin=['owner','admin'].includes(data.role);
 const run=(action:string,id?:string,extra?:object)=>act({action,id,...extra},'Queue updated.',reload);
 return <div className="rm-studio">{status}
 {admin&&<section className="panel"><div className="rm-head"><h2>Workflow builder</h2><button className="secondary" disabled={busy} onClick={()=>run('process')}>Process next job</button></div>
 <p>{data.scheduler?'Scheduled runs depend on the external cron trigger.':'Scheduler not configured. Process queued work manually.'} All messages stay in draft until reviewed.</p>
 <form className="rm-builder" onSubmit={async e=>{const form=e.currentTarget,f=fields(e);if(await act({action:'create',...f,start:f.start?new Date(f.start).toISOString():undefined},'Workflow saved.'))form.reset()}}>
 <label>Name<input name="name" required maxLength={100} placeholder="Monday briefing"/></label>
 <label>Trigger<select name="trigger" defaultValue="daily">{Object.entries(triggerNames).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
 <label>Action<select name="recipe">{Object.entries(recipeNames).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
 <label>First recurring run (local)<input name="start" type="datetime-local"/></label>
 <label>Instructions<input name="brief" required maxLength={1500} placeholder="Summarize the team queue"/></label><button className="primary" disabled={busy}>Create workflow</button></form></section>}
 <div className="rm-grid"><section className="panel"><h2>Automations</h2>{!data.rules.length&&<p>No workflows yet.</p>}{data.rules.map(r=><div className="rm-row" key={r.id}><div><b>{r.name}</b><p>{triggerNames[r.trigger]} · {recipeNames[r.recipe]}</p><small>{!r.active?'Paused':r.nextAt?'Next '+new Date(r.nextAt).toLocaleString():'Waiting for event'}</small></div>{admin&&<div>{r.active&&<button disabled={busy} className="secondary" onClick={()=>run('run',r.id)}>Run now</button>} <button className="rm-link" disabled={busy} onClick={()=>run('toggle',r.id,{active:!r.active})}>{r.active?'Pause':'Resume'}</button></div>}</div>)}</section>
 <section className="panel"><h2>Notifications · {data.notes.filter(n=>n.status==='unread').length} unread</h2>{!data.notes.length&&<p>Reports and drafts appear here.</p>}{data.notes.map(n=><div className="rm-row" key={n.id}><div><b>{n.title}</b><p dir="auto">{n.body}</p><small>{new Date(n.createdAt).toLocaleString()}</small><br/><button className="rm-link" onClick={()=>prepare(n.body)}>Prepare external action ↗</button></div>{admin&&n.status==='unread'&&<button className="secondary" disabled={busy} onClick={()=>run('read',n.id)}>Mark read</button>}</div>)}</section></div>
 <section className="panel"><h2>Execution history</h2>{data.jobs.map(j=><div className="rm-row" key={j.id}><div><b>{data.rules.find(r=>r.id===j.key.split(':')[1])?.name}</b><p>{j.status} · {j.attempts} attempts · {new Date(j.createdAt).toLocaleString()}</p><small>{j.error} {j.status==='retry'&&'Next retry '+new Date(j.dueAt).toLocaleString()}</small></div>{admin&&j.status==='failed'&&<button disabled={busy} className="secondary" onClick={()=>run('retry',j.id)}>Retry</button>}</div>)}</section>
 </div>
}
export function Metrics(){
 const {data:d,status}=usePanel<Awaited<ReturnType<typeof metrics>>>('?tab=metrics');
 if(!d)return status;
 const money=(cost:number|null)=>cost==null?'Unpriced':'$'+cost.toFixed(5);
 return <section className="panel rm-studio"><h2>Workforce performance · last 30 days</h2><div className="rm-builder">
 {Object.entries({'Completed tasks':d.tasks,'Active chats · 15 min':d.active,'Customers in inbox':d.customers,'Gmail sends':d.sent,'Voice session seconds':d.seconds,'Speech characters':d.characters,'Agent tokens':d.tokens,'Agent cost estimate':money(d.agentCost),'Voice cost estimate':money(d.voiceCost),'Estimated time saved':d.tasks*5+' min'}).map(([title,n])=><div key={title}><small>{title}</small><h2>{n}</h2></div>)}</div>
 <p>Workflow runs · {Object.entries(d.jobs).map(([k,n])=>n+' '+k).join(' · ')||'No jobs yet'}</p>
 {d.team.map(t=><div key={t.agent} className="rm-rate"><b>{roles[t.agent].name}</b><progress aria-label={t.agent+' success'} max={t.count||1} value={t.ok}/><small>{t.count?Math.round(100*t.ok/t.count)+'% success · '+Math.round(100*(t.count-t.ok)/t.count)+'% failed · '+t.count+' runs':'No runs'}</small></div>)}
 <small>Rates cover runs involving each agent. Time saved assumes five minutes per completed task. Counts use creation dates. Voice duration is reported by the browser. Estimates use configured rates and exclude embedding and inbox costs.</small>
 </section>
}
