'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { ProviderConnection, type WorkspaceRecord } from './workspace-ui';
import { FileText, Globe, LockKeyhole, Trash2 } from 'lucide-react';

const stages=['new','qualified','proposal','won','lost'];
type Job={id:string;status:string;attempts:number;error?:string;dueAt:string};
type Source={id:string;title:string;body?:string;section?:number;sourceUrl?:string};
type Member={id:string;email:string;role:string};
type State={jobs:Job[];mailbox:{email:string}|null;role:string;mode:string;gmailConfigured:boolean;semantic:boolean;aiConfigured:boolean;members:Member[];documents?:WorkspaceRecord[];sites:boolean;pgvector:boolean};
type Meta={score?:number;intent?:string;sources?:Source[];delivery?:string;edited?:boolean;inquiryId?:string;cost?:number|null;tokens?:number;elapsedMs?:number};
const meta=(r:WorkspaceRecord)=>JSON.parse(r.meta) as Meta;
export const betaViews=['Command Center','CRM','Knowledge Base','Approvals','Analytics','Integrations','Settings'];

export function BetaWorkspace({view,records,reload,navigate}:{view:string;records:WorkspaceRecord[];reload:()=>Promise<void>;navigate:(view:string)=>void}){
  const [state,setState]=useState<State>(),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState(''),[matches,setMatches]=useState<Source[]>([]),[invite,setInvite]=useState(''),[selected,setSelected]=useState<string>();
  const [citation, setCitation] = useState<Source>();
  async function refresh(){
    const response=await fetch(view==='Knowledge Base'?'/api/beta?knowledge=1':'/api/beta',{cache:'no-store'});
    if(!response.ok)throw new Error('Could not load workspace controls.');
    setState(await response.json());
  }
  useEffect(()=>{refresh().catch(e=>setError(e.message));},[]);
  async function request(body:object|FormData,path='/api/beta'){
    const form=body instanceof FormData;
    const response=await fetch(path,{method:'POST',headers:form?undefined:{'Content-Type':'application/json'},body:form?body:JSON.stringify(body)});
    const result=await response.json().catch(()=>({error:'The server could not complete this request.'}));
    if(!response.ok)throw new Error(result.error);
    return result;
  }
  async function perform(fn:()=>Promise<void>){
    setBusy(true);setError('');setNotice('');
    try{await fn();await Promise.all([refresh(),reload()]);}catch(e){setError(e instanceof Error?e.message:'Request failed.');}finally{setBusy(false);}
  }
  function mutate(action:string,rest:object={},message='Workspace updated.'){
    return perform(async()=>{await request({action,...rest});setNotice(message);});
  }
  const form=(fn:(data:FormData)=>Promise<void>)=>(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();const input=new FormData(e.currentTarget);void perform(()=>fn(input));};
  const byKind=(kind:string)=>records.filter(r=>r.kind===kind);
  const reviewer=!!state&&['owner','admin','reviewer'].includes(state.role);
  const agent=!!state&&['owner','admin','agent'].includes(state.role);
  const admin=!!state&&['owner','admin'].includes(state.role);
  const live=state?.mode==='live';
  const access = (label:string, defaultValue='workspace') => admin && <label>{label}
    <select name="scope" defaultValue={defaultValue} onChange={()=>setMatches([])}>
      <option value="workspace">Workspace and agents</option>
      <option value="restricted">Owners and admins only</option>
    </select>
  </label>;
  function manageDocument(id:string, scope:'workspace'|'restricted'|'delete'){
    const remove = scope==='delete';
    const question = remove?'Remove this document and all of its excerpts?':
      scope==='restricted'?'Limit this document to owners and admins?':'Share this document with everyone in the workspace and allow agents to quote it?';
    if(!window.confirm(question+' This does not change previous drafts or history.')) return;
    void perform(async()=>{
      await request({action:remove?'delete':'access',id,scope},'/api/knowledge');
      setMatches([]);
      setNotice(remove?'Document removed.':'Document access updated.');
    });
  }
  const leads=byKind('lead'), lead=leads.find(r=>r.id===selected);
  const approvals=byKind('approval'), reviewed=approvals.filter(r=>['approved','rejected','sent','sending','send unconfirmed'].includes(r.status));
  const approved=reviewed.filter(r=>r.status!=='rejected');
  const runs=byKind('audit').filter(r=>r.title==='Agents completed inquiry').map(meta);
  const rate=(n:number,total:number)=>total?`${Math.round(n*100/total)}%`:'—';
  return <div className="beta-workspace" aria-busy={busy}>
    {error&&<p className="error" role="alert">{error}</p>}{notice&&<p className="notice" role="status">{notice}</p>}
    {!state&&!error&&<p role="status">Loading workspace controls…</p>}
    {view==='Command Center'&&<div className="bottom-grid">
      <section className="panel"><h2>New customer inquiry</h2><p>{live?'Manual inquiries generate drafts for review. Gmail imports can be sent after approval.':'Demo inquiries use sample data and simulated delivery.'}</p>
        <form onSubmit={form(async data=>{await request({action:'enqueue',key:crypto.randomUUID(),...Object.fromEntries(data)});setNotice('Inquiry queued.');await request({action:'run'});setNotice('Workflow processed. Check the queue or review the draft.');})}>
          <label>Customer email<input required name="email" type="email" defaultValue={live?'':'alex@example.com'}/></label>
          <label>Customer inquiry<textarea required maxLength={12000} name="body" defaultValue={live?'':'What does the Growth plan cost and how long is onboarding?'}/></label>
          <button className="primary" disabled={busy||!agent}>{busy?'Working…':'Run workflow'}</button>
        </form>
      </section>
      <section className="panel"><div className="section-title"><h2>Workflow queue</h2><button onClick={()=>void refresh().catch(e=>setError(e.message))}>Refresh</button></div>
        <button className="secondary" disabled={busy||!agent} onClick={()=>mutate('run')}>Process next job</button>
        {state?.jobs.map(j=><div className="beta-row" key={j.id}><div><b>{j.status}</b><small>{j.attempts} attempts {j.error&&`· ${j.error}`}{j.status==='retry'&&` · ${new Date(j.dueAt).toLocaleString()}`}</small></div>{j.status==='failed'&&<button className="secondary" disabled={busy||!agent} onClick={()=>mutate('retry',{id:j.id})}>Requeue</button>}</div>)}
        {!state?.jobs.length&&<p>No workflows yet.</p>}<button className="secondary" disabled={busy} onClick={()=>navigate('Approvals')}>Review drafts</button>
      </section></div>}
    {view==='Integrations'&&<section className="panel"><h2>Gmail</h2>
      <p>{state?.mailbox?`Connected to ${state.mailbox.email}`:!live?'Demo workspace · simulated delivery only':state?.gmailConfigured?'Connect one inbox to import new customer messages.':'Google OAuth credentials are required on the server.'}</p>
      <div className="beta-actions">
        {!state?.mailbox&&<button className="primary" disabled={busy||!admin||!live||!state?.gmailConfigured} onClick={()=>perform(async()=>{const {url}=await request({},'/api/beta/oauth');location.assign(url);})}>Connect Gmail</button>}
        {state?.mailbox&&<><button className="primary" disabled={busy||!admin} onClick={()=>perform(async()=>{const result=await request({action:'sync'});setNotice(`${result.imported} new inquiries queued.`);})}>Sync inbox</button><button className="secondary" disabled={busy||!admin} onClick={()=>mutate('disconnect',{},'Mailbox disconnected.')}>Disconnect</button></>}
      </div><p>Imported inquiries enter the workflow queue. Replies can be sent from Approvals.</p>
      {live&&admin&&<ProviderConnection configured={state?.aiConfigured??false}/>}
    </section>}
    {view==='Knowledge Base'&&<>
      <div className="bottom-grid">
        <section className="panel">
          <h2>Upload knowledge</h2>
          <p>PDF, DOCX, TXT or CSV up to 4 MB. The first 64,000 characters are indexed.</p>
          {agent?<form onSubmit={form(async data=>{await request(data);setNotice('Document indexed.');})}>
            <small>JSON and XLSX use text indexing. For OCR use JPG, PNG or .scan.pdf with a configured live provider.</small><label>File<input required type="file" name="file" accept=".pdf,.docx,.txt,.csv,.json,.xlsx,.png,.jpg,.jpeg"/></label>
            {access('Document access')}
            <button className="primary" disabled={busy}>Upload and index</button>
          </form>:<p>Ask an agent or admin to add sources.</p>}
          {admin&&<details style={{marginTop:20}}>
            <summary>Import a website</summary>
            {!live?<p>Website imports are available in live workspaces.</p>:!state?.sites?
              <p>Set KNOWLEDGE_HOSTS on the server to allow trusted sites.</p>:
              <form onSubmit={form(async data=>{
                await request({action:'website',...Object.fromEntries(data)},'/api/knowledge');
                setNotice('Website snapshot indexed.');
              })}>
                <p>Import a single public page. Use its direct address without a query string.</p>
                <label>Page URL<input required name="url" type="url" maxLength={1500} placeholder="https://docs.example.com/faq"/></label>
                {access('Page access','restricted')}
                <button className="secondary" disabled={busy}>Import page</button>
              </form>}
          </details>}
        </section>
        <section className="panel">
          <h2>Search knowledge</h2>
          <p>{live&&state?.semantic?`Hybrid search · ${state.pgvector?'pgvector':'local cosine'} and keywords`:'Keyword search · ranked by relevance'}</p>
          {live&&state?.semantic&&<small>Queries and imported excerpts go to the configured embedding provider, including restricted content.</small>}
          <form onSubmit={form(async data=>{
            setMatches([]);
            const result=await request({action:'search',body:data.get('query'),value:data.get('scope')||'workspace'});
            setMatches(result.sources);
            setNotice(result.sources.length?'Sources found.':'No matching sources.');
          })}>
            <label>Question<input name="query" required maxLength={1500}/></label>
            {access('Search in')}
            <button className="secondary" disabled={busy}>Search</button>
          </form>
          {matches.map(s=><div className="beta-row" key={s.id}><div>
            <b>{s.title}{s.section&&` · excerpt ${s.section}`}</b>
            {s.sourceUrl&&<small>{s.sourceUrl}</small>}
            <p>{s.body}</p>
          </div></div>)}
        </section>
      </div>
      {!!state?.documents?.length&&<section className="panel">
        <h2>Indexed documents</h2>
        <p>Only workspace documents can appear in agent answers and shared drafts.</p>
        {state.documents.map(r=>{
          const info = JSON.parse(r.meta) as {sourceUrl?:string; chunks:number; semantic:boolean};
          const restricted = r.kind==='restrictedDocument';
          const Icon = restricted?LockKeyhole:info.sourceUrl?Globe:FileText;
          return <div className="beta-row" key={r.id}>
            <div>
              <b><Icon size={15} aria-hidden/> {r.title}</b>
              <small>{restricted?'Owners and admins only':'Workspace'} · {info.chunks} {info.chunks===1?'excerpt':'excerpts'} · {info.semantic?'Embedded':'Keywords'} · {new Date(r.createdAt).toLocaleDateString()}</small>
              {info.sourceUrl&&<small>{info.sourceUrl}</small>}
              <p>{r.body}</p>
            </div>
            {admin&&<div className="beta-actions">
              <button className="secondary" disabled={busy} onClick={()=>manageDocument(r.id,restricted?'workspace':'restricted')}>{restricted?'Share with workspace':'Restrict access'}</button>
              <button className="secondary" disabled={busy} aria-label={`Remove ${r.title}`} onClick={()=>manageDocument(r.id,'delete')}><Trash2 size={15}/> Remove</button>
            </div>}
          </div>;
        })}
      </section>}
    </>}
    {view==='CRM'&&<><div className="beta-kanban">{stages.map(stage=><section className="panel" key={stage}><h2>{stage}</h2>{leads.filter(r=>(stages.includes(r.status)?r.status:'new')===stage).map(r=><div className="beta-lead" key={r.id}><button className="text-link" onClick={()=>setSelected(r.id)}>{r.title}</button><small>{meta(r).score===undefined?'Unscored':`Score ${meta(r).score}/100`}</small><select aria-label={`Stage for ${r.title}`} value={stage} disabled={!agent||busy} onChange={e=>mutate('stage',{id:r.id,value:e.target.value})}>{stages.map(s=><option key={s}>{s}</option>)}</select></div>)}</section>)}</div>
      {lead&&<section className="panel"><div className="section-title"><h2>{lead.title}</h2><button onClick={()=>setSelected(undefined)}>Close history</button></div>{byKind('inquiry').filter(r=>r.title.toLowerCase()===lead.title.toLowerCase()).map(r=><div className="beta-row" key={r.id}><div><b>{new Date(r.createdAt).toLocaleString()} · {r.status}</b><p>{r.body}</p></div></div>)}<button className="secondary" onClick={()=>navigate('Tasks')}>Open follow-up tasks</button></section>}
    </>}
    {view==='Approvals'&&<>{!approvals.length&&<section className="panel"><h2>No replies to review</h2><button className="secondary" onClick={()=>navigate('Command Center')}>Open Command Center</button></section>}{approvals.map(r=>{
      const info=meta(r);
      return <section className="panel record" key={r.id}><div className="record-head"><h3>{r.title}</h3><span className="status">{r.status}</span></div>
        <p>{info.delivery&&info.delivery!=='simulation'?info.delivery+' · separate send step':'Simulated delivery'}{info.edited?' · edited':''}</p>
        {r.status==='pending'&&reviewer?<form onSubmit={form(async data=>{await request({action:'edit',id:r.id,body:data.get('body')});setNotice('Draft saved.');})}><label htmlFor={`reply-${r.id}`}>Reply</label><textarea id={`reply-${r.id}`} key={r.body} name="body" defaultValue={r.body} required maxLength={12000}/><button className="secondary" disabled={busy}>Save edit</button></form>:<p className="record-body">{r.body}</p>}
        {!!info.sources?.length&&<div className="beta-row"><div>
          <small>Sources</small>
          {info.sources.map(s=><div key={s.id}>
            <button type="button" className="text-link" disabled={busy} onClick={()=>void perform(async()=>{
              setCitation(citation?.id===s.id?undefined:(await request({action:'citation',id:s.id},'/api/knowledge')).source);
            })}>{s.title}{s.section?` (excerpt ${s.section})`:''}</button>
            {citation?.id===s.id&&<><small>{citation?.sourceUrl}</small><p>{citation?.body}</p></>}
          </div>)}
        </div></div>}
        {reviewer&&r.status==='pending'&&<div className="beta-actions"><button className="secondary" disabled={busy} onClick={()=>mutate('review',{id:r.id,value:'rejected'},'Reply rejected.')}>Reject</button><button className="primary" disabled={busy} onClick={()=>mutate('review',{id:r.id,value:'approved'},'Saved draft approved.')}>Approve saved draft</button></div>}
        {reviewer&&live&&r.status==='approved'&&info.delivery&&info.delivery!=='simulation'&&<button className="primary" disabled={busy} onClick={()=>mutate('send',{id:r.id},'Provider accepted the reply.')}>Send approved reply</button>}
        {['sending','send unconfirmed'].includes(r.status)&&<p>Check Gmail Sent before attempting another reply.</p>}
      </section>;
    })}</>}
    {view==='Analytics'&&<section className="panel"><h2>Agent performance</h2><p>Based on the latest workspace records. Approval and rejection rates use reviewed drafts. Edit rate uses all drafts.</p><div className="stats beta-metrics">
      {Object.entries({'Approval rate':rate(approved.length,reviewed.length),'Edit rate':rate(approvals.filter(r=>meta(r).edited).length,approvals.length),'Rejection rate':rate(reviewed.length-approved.length,reviewed.length),'Completed runs':runs.length,'AI tokens':runs.reduce((a,r)=>a+(r.tokens||0),0),'Mean processing time':runs.length?`${(runs.reduce((a,r)=>a+(r.elapsedMs||0),0)/runs.length/1000).toFixed(1)} s`:'—','Known draft cost':runs.some(r=>typeof r.cost==='number')?`$${runs.reduce((a,r)=>a+(r.cost||0),0).toFixed(4)}`:'Unpriced','Gmail replies sent':approvals.filter(r=>r.status==='sent').length}).map(([k,v])=><article className="stat" key={k}><span>{k}</span><strong>{v}</strong></article>)}
    </div><small>Draft cost uses configured token rates and excludes embeddings, failed requests and Gmail charges.</small></section>}
    {view==='Settings'&&<section className="panel"><h2>Workspace access</h2><p>{live?'Live workspace':'Demo workspace'} · {state?.role}</p>
      {admin&&live&&<form onSubmit={form(async data=>{const result=await request({action:'invite',email:data.get('email'),value:data.get('role')});setInvite(`${location.origin}/#invite=${result.invite}`);})}><label>Invite work email<input name="email" type="email" required/></label><label>Role<select name="role"><option value="agent">Agent</option><option value="reviewer">Reviewer</option></select></label><button className="primary" disabled={busy}>Create invitation link</button></form>}
      {invite&&<label>Single-use invitation · expires in 24 hours<input readOnly value={invite} onFocus={e=>e.currentTarget.select()}/></label>}
      {state?.members.map(m=><div className="beta-row" key={m.id}><b>{m.email}</b>{m.role==='owner'?<span>Owner</span>:<select value={m.role} aria-label={`Role for ${m.email}`} disabled={busy} onChange={e=>mutate('member',{id:m.id,value:e.target.value})}><option>agent</option><option>reviewer</option><option>admin</option></select>}</div>)}
    </section>}
  </div>;
}
