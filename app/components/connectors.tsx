'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { ArrowUpRight, AudioLines, Braces, CalendarDays, ChevronRight, KeyRound, MessagesSquare, Network, RefreshCw, ShieldCheck, Users, Webhook, X } from 'lucide-react';
import { providerNames, type IntegrationState, type Marketplace, type Provider } from '../../lib/connectors-contract';
import './connectors.css';

const cards = {
  whatsapp: {Icon:MessagesSquare, copy:'Send a text reply to an opted-in customer.', setup:'Set the Meta Graph version on the server.'},
  calendar: {Icon:CalendarDays, copy:'Reserve a time and invite a guest.', setup:'Configure Google Calendar OAuth on the server.'},
  mcp: {Icon:Network, copy:'Run one approved tool with a text input.', setup:'Allow a server endpoint and tool name.'},
  api: {Icon:Braces, copy:'Post a text payload to a trusted endpoint.', setup:'Set the HTTPS endpoint on the server.'},
  webhook: {Icon:Webhook, copy:'Send a signed event to a receiver.', setup:'Set the webhook URL on the server.'},
};
const instructions = {
  whatsapp:'Use a number with consent and an open WhatsApp customer service window.',
  calendar:'RADMIO checks for conflicts on the primary calendar. Adding a guest sends a Google invitation.',
  mcp:'The selected tool receives only the approved text. Review the tool name before executing.',
  api:'The endpoint receives a JSON object with a text field.',
  webhook:'The receiver gets an event ID, event type, approved text and signature headers.',
};
const buttons = {calendar:'Create event',whatsapp:'Send text',mcp:'Run tool',api:'Post to API',webhook:'Send webhook'};
const api='/api/connectors';
type Props = {reload:()=>Promise<void>;navigate:(view:string)=>void;draft?:string};
type Mutate = (payload:object)=>Promise<boolean>;

async function readMarketplace():Promise<Marketplace>{
  const r=await fetch(api,{cache:'no-store'});
  if(!r.ok) throw new Error('Could not load connector settings. Refresh and check your access.');
  return r.json();
}

function LinkForm({item,busy,mutate}:{item:IntegrationState;busy:boolean;mutate:Mutate}){
  const provider=item.provider;
  if(provider==='calendar')return <button disabled={busy} className="primary" onClick={()=>mutate({action:'calendar'})}>Connect Google Calendar <ArrowUpRight size={15}/></button>;
  function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const details={provider,...Object.fromEntries(new FormData(e.currentTarget))};
    e.currentTarget.reset();
    void mutate({action:'connect',details});
  }
  return <form onSubmit={submit} autoComplete="off">
    {provider==='whatsapp'&&<label>Phone number ID<input name="phoneId" required pattern="[0-9]{5,25}" inputMode="numeric" maxLength={25}/></label>}
    <label>{provider==='webhook'?'Shared signing secret':'Access token'}<input type="password" name="token" autoComplete="new-password" required minLength={provider==='webhook'?32:8} maxLength={4096}/></label>
    <p><KeyRound size={14}/> Credentials are encrypted on the server. {provider==='api'||provider==='webhook'?'The endpoint receives no test request.':'We check access before saving.'}</p>
    <button className="primary" disabled={busy}>{provider==='api'||provider==='webhook'?'Save credentials':'Verify and save'}</button>
  </form>;
}

function DraftForm({provider,busy,draft,mutate}:{provider:Provider;busy:boolean;draft?:string;mutate:Mutate}){
  const calendar=provider==='calendar';
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const form=e.currentTarget;
    const data=new FormData(form);
    const start=data.get('start');
    const body={
      provider,text:data.get('text'),to:data.get('to')||undefined,
      ...(calendar&&start?{start:new Date(String(start)).toISOString(),minutes:Number(data.get('minutes'))}:{}),
    };
    if(await mutate({action:'draft',draft:body}))form.reset();
  }
  return <form onSubmit={submit}>
    <p>{instructions[provider]}</p>
    {provider==='whatsapp'&&<label>Recipient with country code<input type="tel" name="to" placeholder="+14155550123" required pattern="\+[1-9][0-9]{6,14}"/></label>}
    {calendar&&<>
      <label>Guest email · optional<input type="email" name="to" maxLength={254}/></label>
      <div className="cn-time">
        <label>Start · {Intl.DateTimeFormat().resolvedOptions().timeZone}<input type="datetime-local" name="start" required/></label>
        <label>Minutes<input type="number" name="minutes" required min={5} max={240} defaultValue={30}/></label>
      </div>
    </>}
    <label>{calendar?'Event title':'Text'}
      {calendar?<input name="text" required maxLength={250} defaultValue={draft?.split('\n')[0]?.slice(0,250)}/>:
        <textarea name="text" required maxLength={4000} defaultValue={draft}/>}
    </label>
    <button className="primary" disabled={busy}><ShieldCheck size={16}/> Submit for review</button>
  </form>;
}

export function Connectors({reload,navigate,draft}:Props){
  const [state,setState]=useState<Marketplace>();
  const [selected,setSelected]=useState<Provider>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [confirmDisconnect,setConfirmDisconnect]=useState(false);
  const item=state?.settings.find(service=>service.provider===selected);
  const owner=state?.role==='owner';
  const admin=owner||state?.role==='admin';
  const review=admin||state?.role==='reviewer';
  const prepare=admin||state?.role==='agent';
  useEffect(()=>{
    let stale=false;
    readMarketplace().then(data=>{if(!stale)setState(data)}).catch(e=>{if(!stale)setError(e.message)});
    const url=new URL(location.href),calendar=url.searchParams.get('calendar');
    if(calendar){
      if(calendar==='linked')setNotice('Google Calendar linked.');
      else setError('Calendar could not be linked. Check the OAuth permissions and callback.');
      url.searchParams.delete('calendar');
      history.replaceState(null,'',url);
    }
    return ()=>{stale=true};
  },[]);

  async function refresh(){
    setBusy(true);
    try{ setState(await readMarketplace()); }
    catch{ setError('Unable to refresh. Check the provider before repeating an action.'); }
    finally{ setBusy(false); }
  }
  async function mutate(payload:object){
    setBusy(true);setNotice('');setError('');setConfirmDisconnect(false);
    try{
      const r=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      const data=await r.json();
      if(!r.ok){setError(data.error||'Request failed.');return false;}
      if(data.url){location.assign(data.url);return true;}
      setNotice(data.message);
      return true;
    }catch{
      setError('The service did not confirm the result. Check the provider before trying again.');
      return false;
    }finally{await Promise.all([refresh(),reload().catch(()=>undefined)]);}
  }
  function choose(provider?:Provider){
    setSelected(selected===provider?undefined:provider);setConfirmDisconnect(false);
    setNotice('');setError('');
  }
  return <section className="cn-market" aria-busy={busy}>
    <div className="cn-row">
      <h2>Service connections</h2>
      <button className="secondary" disabled={busy} onClick={()=>{setError('');void refresh()}}><RefreshCw size={14}/> Refresh</button>
    </div>
    {error&&<p className="error" role="alert">{error}</p>}
    {notice&&<p className="notice" role="status">{notice}</p>}
    {!state&&!error&&<p role="status">Checking connections…</p>}
    {state&&<>
      {!state.live?<p>Demo mode keeps external services off.</p>:!state.encrypted?
        <p>To enable external actions, configure the server credential key.</p>:
        <p>{draft?'Choose a linked service to adapt the agent’s draft. ':''}Each outbound action requires review and a separate execution step.</p>}
      <div className="cn-grid">
        <button className="cn-card" onClick={()=>navigate('CRM')}>
          <span><Users size={19}/><strong>RADMIO CRM</strong><ChevronRight size={15}/></span>
          <small>Manage leads, follow-ups and history.</small><b>Built in</b>
        </button>
        <button className="cn-card" onClick={()=>navigate('AI Workforce')}>
          <span><AudioLines size={19}/><strong>ElevenLabs</strong><ChevronRight size={15}/></span>
          <small>Choose an agent and configure a voice.</small><b>{!state.live?'Demo · off':state.voice?'Server key configured':'Server key required'}</b>
        </button>
        {state.settings.map(service=>{
          const {provider}=service;
          const {Icon,copy}=cards[provider];
          return <button key={provider} className="cn-card" aria-expanded={selected===provider} onClick={()=>choose(provider)}>
            <span><Icon size={19}/><strong>{providerNames[provider]}</strong><ChevronRight size={15}/></span>
            <small>{copy}</small>
            <b>{!state.live?'Demo · off':service.saved?service.verified?'Verified at setup':'Saved · unverified':
              service.linked?'Setup changed':service.available?'Link available':'Server setup required'}</b>
          </button>;
        })}
      </div>
      {item&&<article key={item.provider} className="panel cn-editor">
        <div className="cn-row">
          <h3>{providerNames[item.provider]}</h3>
          <button className="icon" aria-label="Close service" onClick={()=>choose()}><X size={18}/></button>
        </div>
        {item.target&&<p>{item.target}{item.label&&item.label!==item.target?' · '+item.label:''}{item.saved?' · Saved '+new Date(item.saved).toLocaleString():''}</p>}
        {!state.live?<p>Sign in to a live workspace to use this service.</p>:!state.encrypted?<p>A server credential key is required.</p>:
          !item.available?<p>{cards[item.provider].setup}</p>:item.saved?
          prepare?<DraftForm provider={item.provider} mutate={mutate} busy={busy} draft={draft}/>:<p>You can review submitted actions below.</p>:
          !owner?<p>Only a workspace owner can link this service.</p>:<LinkForm item={item} mutate={mutate} busy={busy}/>}
        {owner&&item.linked&&<div className="cn-disconnect">
          {confirmDisconnect?<><p>Remove the saved credential and invalidate open drafts? In-flight requests may still finish.</p>
            <button className="secondary" disabled={busy} onClick={()=>setConfirmDisconnect(false)}>Cancel</button>
            <button className="secondary" disabled={busy} onClick={()=>mutate({action:'disconnect',provider:item.provider})}>Confirm disconnect</button></>:
          <button className="secondary" disabled={busy} onClick={()=>setConfirmDisconnect(true)}>Disconnect</button>}
        </div>}
      </article>}
      {state.live&&<article className="panel cn-review">
        <h3>External action review</h3>
        <p>Requests expire after 24 hours. Check destinations and text before approval. Gmail replies stay in <button onClick={()=>navigate('Approvals')}>Approvals</button>.</p>
        {!state.actions.length&&<small>No requests yet.</small>}
        {state.actions.map(action=>{
          const {id,status,draft:message,active}=action;
          const open=['pending','approved'].includes(status);
          return <div className="cn-action" key={id}>
            <div className="cn-row"><strong>{providerNames[message.provider]} · {action.label}</strong><b>{status}</b></div>
            <small>{new Date(action.created).toLocaleString()}</small>
            {message.to&&<p>{message.provider==='calendar'?'Invite guest':'Send to'} <strong>{message.to}</strong></p>}
            {message.start&&<p>{new Date(message.start).toLocaleString()} · {message.minutes} min · {message.start}</p>}
            <p className="cn-message" dir="auto">{message.text}</p>
            {open&&!active&&<p>Connection changed. Create a new request.</p>}
            {['executing','unconfirmed'].includes(status)&&<p>Check the provider before creating another request.</p>}
            <div className="cn-buttons">
              {review&&open&&<button className="secondary" disabled={busy} onClick={()=>mutate({action:'reject',id})}>Reject</button>}
              {review&&active&&status==='pending'&&<button className="primary" disabled={busy} onClick={()=>mutate({action:'approve',id})}>Approve request</button>}
              {admin&&active&&status==='approved'&&<button className="primary" disabled={busy} onClick={()=>mutate({action:'execute',id})}>{buttons[message.provider]} <ArrowUpRight size={15}/></button>}
            </div>
          </div>;
        })}
      </article>}
    </>}
  </section>;
}
