'use client';
import { useEffect, useRef, useState } from 'react';
import { ArrowDownLeft, ArrowRight, ArrowUpRight, AudioLines, Bot, Check, CheckCheck, ChevronRight, Command, CornerDownLeft, Database, FileText, Inbox, ListTodo, LoaderCircle, Search, ShieldCheck, Sparkles, Workflow, X, Zap } from 'lucide-react';

export type WorkspaceRecord = { id: string; kind: string; title: string; body: string; status: string; meta: string; createdAt: string };
export function Count({ value }: { value: number }) {
  const [shown, setShown] = useState(value);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setShown(value); return; }
    let frame = 0; const start = performance.now();
    function tick(now: number) { const t = Math.min((now - start) / 650, 1); setShown(Math.round(value * (1 - (1 - t) ** 3))); if (t < 1) frame = requestAnimationFrame(tick); }
    frame = requestAnimationFrame(tick); return () => cancelAnimationFrame(frame);
  }, [value]);
  return <>{shown}</>;
}

export function BrandNetwork({ compact = false }: { compact?: boolean }) {
  return <div className={`brand-network ${compact ? 'compact' : ''}`} aria-hidden="true">
    <div className="network-grid" /><div className="network-halo halo-one" /><div className="network-halo halo-two" />
    <svg className="network-lines" viewBox="0 0 500 320"><path d="M110 80 C180 80 170 160 250 160 S340 80 390 80 M110 248 C180 248 170 160 250 160 S340 248 390 248" /><path className="travel-line" d="M110 80 C180 80 170 160 250 160 S340 248 390 248" /></svg>
    <div className="network-core"><span>r</span><Sparkles size={18} /></div>
    <div className="network-node node-support"><span><Sparkles size={20} /></span><div><b>Support</b><small>Answers with context</small></div><i /></div>
    <div className="network-node node-sales"><span><ArrowUpRight size={20} /></span><div><b>Sales</b><small>Every lead, captured</small></div><i /></div>
    <div className="network-node node-ops"><span><Workflow size={20} /></span><div><b>Operations</b><small>Next steps, organized</small></div><i /></div>
    <div className="network-note"><ShieldCheck size={13} /> You make the final call</div>
    <div className="spark s1" /><div className="spark s2" /><div className="spark s3" />
  </div>;
}

export function Overview({ records, provider, onNavigate }: { records: WorkspaceRecord[]; provider: string; onNavigate: (view: string) => void }) {
  const [range, setRange] = useState(7);
  const list = (kind: string) => records.filter(r => r.kind === kind);
  const inquiries = list('inquiry'), leads = list('lead'), approvals = list('approval'), tasks = list('task');
  const pending = approvals.filter(r => r.status === 'pending');
  const approved = approvals.filter(r => r.status === 'approved').length;
  const day = 86400000, today = new Date(); today.setHours(0, 0, 0, 0);
  const buckets = Array.from({ length: range }, (_, i) => {
    const date = new Date(today.getTime() - (range - 1 - i) * day);
    return { date, count: inquiries.filter(r => { const t = new Date(r.createdAt).getTime(); return t >= date.getTime() && t < date.getTime() + day; }).length };
  });
  const max = Math.max(1, ...buckets.map(b => b.count));
  const points = buckets.map((b, i) => `${20 + i * 560 / (range - 1)},${130 - b.count / max * 100}`).join(' ');
  const done = tasks.filter(r => r.status === 'completed').length;
  const percentage = tasks.length ? Math.round(done / tasks.length * 100) : 0;
  const stats = [
    { title: 'Inquiries handled', value: inquiries.length, note: 'Support in action', Icon: Inbox, color: 'lavender', view: 'Inbox' },
    { title: 'Leads captured', value: leads.length, note: 'Your next opportunities', Icon: ArrowUpRight, color: 'mint', view: 'CRM' },
    { title: 'Awaiting your review', value: pending.length, note: 'A human touch matters', Icon: ShieldCheck, color: 'peach', view: 'Approvals' },
    { title: 'Tasks completed', value: done, note: `${tasks.length - done} open follow-ups`, Icon: CheckCheck, color: 'sky', view: 'Tasks' },
  ];
  return <div className="overview-stack">
    <section className="hero hero-v2"><div className="hero-copy"><span className="hero-chip"><span className="live-dot" /> THE FUTURE OF WORK IS A TEAM</span><h2>Less busywork.<br />More <span>possibility.</span></h2><p>Meet the AI team that turns everyday conversations<br className="desktop-break" /> into your next big opportunity.</p><button className="hero-cta" onClick={() => onNavigate('Command Center')}>Put your team to work <ArrowUpRight size={17} /></button><div className="hero-proof"><div className="mini-avatars"><span>S</span><span>S</span><span>O</span></div><span>Three agents. One connected workflow.</span></div></div><BrandNetwork compact /></section>
    <section className="stats stats-v2">{stats.map(({ title, value, note, Icon, color, view }, i) => <button className="stat stat-v2" key={title} onClick={() => onNavigate(view)} style={{ animationDelay: `${80 + i * 60}ms` }}><div className="stat-top"><span>{title}</span><span className={`metric-icon ${color}`}><Icon size={17} /></span></div><strong><Count value={value} /></strong><div className="stat-note"><span>{note}</span><ArrowUpRight size={13} /></div></button>)}</section>
    <div className="dashboard-columns"><section className="panel flow-chart"><div className="section-title"><div><h2>Work, moving forward</h2><p>Customer inquiries in your workspace</p></div><div className="segmented" aria-label="Chart period">{[7, 30].map(n => <button key={n} className={range === n ? 'selected' : ''} onClick={() => setRange(n)}>{n} days</button>)}</div></div><div className="chart-summary"><strong><Count value={buckets.reduce((a, b) => a + b.count, 0)} /></strong><span>inquiries this period</span><span className="chart-key"><i /> Support workflow</span></div><div className="line-chart"><div className="chart-y"><span>{max}</span><span>{Math.round(max / 2)}</span><span>0</span></div><svg role="img" aria-label={`Inquiries over the last ${range} days`} viewBox="0 0 600 160" preserveAspectRatio="none"><defs><linearGradient id="chart-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#9b83f0" stopOpacity=".24" /><stop offset="100%" stopColor="#9b83f0" stopOpacity="0" /></linearGradient></defs><path className="chart-gridline" d="M20 30H580M20 80H580M20 130H580" /><polygon points={`20,145 ${points} 580,145`} fill="url(#chart-fill)" /><polyline className="chart-line" points={points} />{buckets.map((b, i) => <circle key={i} className="chart-point" cx={20 + i * 560 / (range - 1)} cy={130 - b.count / max * 100} r={range === 7 ? 3.5 : 2}><title>{b.date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}: {b.count} inquiries</title></circle>)}</svg></div><div className="chart-labels">{buckets.filter((_, i) => i === 0 || i === Math.floor(range / 2) || i === range - 1).map(b => <span key={b.date.toISOString()}>{b.date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>)}</div><div className="chart-caption"><span className="live-dot" /> Actual workspace activity · no sample metrics</div></section>
      <section className="panel focus-card"><div className="section-title"><h2>Your focus today</h2><span className="subtle-icon"><Zap size={16} /></span></div><div className="focus-count"><Count value={pending.length} /><span>responses are waiting<br />for your green light</span></div><div className="review-preview"><span className="review-icon"><ShieldCheck size={21} /></span><div><b>{pending[0] ? 'A customer is waiting' : 'You’re all caught up'}</b><p>{pending[0]?.title.replace('Response to ', '') || 'New drafts will appear here.'}</p></div></div><button className="primary wide" onClick={() => onNavigate('Approvals')}>Open review queue <ArrowRight size={16} /></button><small><ShieldCheck size={11} /> Every response stays in your control.</small></section></div>
    <div className="section-title workforce-heading"><div><span className="eyebrow">GOOD PEOPLE. GREAT BACKUP.</span><h2>Your AI workforce <span>3 SPECIALISTS</span></h2></div><button onClick={() => onNavigate('AI Workforce')}>Meet your team <ArrowUpRight size={15} /></button></div>
    <WorkforceCards records={records} onNavigate={onNavigate} />
    <div className="dashboard-columns lower-columns"><section className="panel activity-panel"><div className="section-title"><div><h2>The latest from your team</h2><p>A clear trail of what happened and why.</p></div><button onClick={() => onNavigate('Audit Logs')}>View activity <ArrowUpRight size={14} /></button></div>{list('audit').slice(0, 4).map((r, i) => <div className="activity activity-v2" key={r.id}><span className={`activity-icon ${i % 2 ? 'mint' : 'lavender'}`}><Check size={15} /></span><div><b>{r.title}</b><p>{r.body}</p><time>{new Date(r.createdAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</time></div><span className="activity-end">Recorded</span></div>)}{!list('audit').length && <div className="activity-empty"><span><AudioLines size={32} /></span><h3>It starts with one conversation.</h3><p>Run your first workflow and watch your team<br />turn an inquiry into a clear next step.</p><button className="secondary" onClick={() => onNavigate('Command Center')}>Create your first workflow <ArrowRight size={14} /></button></div>}</section>
    <section className="panel completion-panel"><div className="section-title"><h2>Follow-through matters.</h2><ListTodo size={18} /></div><div className="completion-ring" style={{ '--progress': `${percentage * 3.6}deg` } as React.CSSProperties}><div><strong><Count value={percentage} /><span>%</span></strong><small>tasks completed</small></div></div><div className="completion-legend"><span><i /> {done} completed</span><span><i /> {tasks.length - done} open</span></div><button className="text-link" onClick={() => onNavigate('Tasks')}>Keep things moving <ArrowUpRight size={14} /></button></section></div>
    <section className="connection-strip"><div className="connection-logo"><Zap size={17} /></div><div><b>{provider.includes('live AI') ? 'Your AI engine is connected.' : 'Ready when you are.'}</b><span>{provider} · Customer delivery remains simulated.</span></div><button onClick={() => onNavigate('Integrations')}>Manage connections <ArrowRight size={14} /></button></section>
    <span className="sr-only">{approved} responses approved</span>
  </div>;
}

export function WorkforceCards({ records = [], onNavigate }: { records?: WorkspaceRecord[]; onNavigate?: (view: string) => void }) {
  const agents = [
    { name: 'Support', label: 'A little more care.', desc: 'Thoughtful answers, grounded in what your business knows.', role: 'CUSTOMER EXPERIENCE', Icon: Sparkles, color: 'lavender', count: records.filter(r => r.kind === 'inquiry').length, metric: 'inquiries drafted', target: 'Inbox', letters: 'SU' },
    { name: 'Sales', label: 'A lot more opportunity.', desc: 'Capture interest. Build relationships. Never lose the next step.', role: 'REVENUE & RELATIONSHIPS', Icon: ArrowUpRight, color: 'mint', count: records.filter(r => r.kind === 'lead').length, metric: 'leads captured', target: 'CRM', letters: 'SA' },
    { name: 'Operations', label: 'Everything, in motion.', desc: 'Turn conversations into follow-ups your team can act on.', role: 'BUSINESS OPERATIONS', Icon: Workflow, color: 'peach', count: records.filter(r => r.kind === 'task').length, metric: 'tasks organized', target: 'Tasks', letters: 'OP' },
  ];
  return <div className="agents agents-v2">{agents.map(({ name, label, desc, role, Icon, color, count, metric, target, letters }) => <article className={`agent agent-v2 ${color}-card`} key={name}><div className="agent-top"><span className={`agent-portrait ${color}`}><Icon size={27} /><span>{letters}</span></span><span className="ready"><i /> On demand</span></div><span className="agent-role">{role}</span><h3>{name} <span>Agent</span></h3><b>{label}</b><p>{desc}</p><div className="agent-footer"><span><b>{count}</b> {metric}</span><button onClick={() => onNavigate?.(target)} aria-label={`Open ${name} work`}><ArrowUpRight size={17} /></button></div></article>)}</div>;
}

export function CommandPalette({ open, onClose, onNavigate, records }: { open: boolean; onClose: () => void; onNavigate: (view: string) => void; records: WorkspaceRecord[] }) {
  const [query, setQuery] = useState(''), [selected, setSelected] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const options = ['Overview', 'Command Center', 'AI Workforce', 'Inbox', 'CRM', 'Knowledge Base', 'Tasks', 'Approvals', 'Analytics', 'Integrations', 'Settings'].filter(v => v.toLowerCase().includes(query.toLowerCase())).map(title => ({ title, view: title, type: 'Navigate', id: title }));
  const kinds: Record<string, string> = { inquiry: 'Inbox', lead: 'CRM', task: 'Tasks', knowledge: 'Knowledge Base', approval: 'Approvals' };
  if (query.trim()) for (const r of records.filter(r => kinds[r.kind] && (r.title + r.body).toLowerCase().includes(query.toLowerCase())).slice(0, 5)) options.push({ title: r.title, view: kinds[r.kind], type: kinds[r.kind], id: r.id });
  useEffect(() => { if (!open) return; previousFocus.current = document.activeElement as HTMLElement; setQuery(''); setSelected(0); input.current?.focus(); return () => { previousFocus.current?.focus(); }; }, [open]);
  useEffect(() => { if(open) document.querySelector('.palette-results > button.selected')?.scrollIntoView({block:'nearest'}); }, [open, selected]);
  useEffect(() => { if (!open) return; const before = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = before; }; }, [open]);
  if (!open) return null;
  function choose(index: number) { if (options[index]) { onNavigate(options[index].view); onClose(); } }
  return <div className="palette-backdrop" onClick={onClose}><section className="palette" role="dialog" aria-modal="true" aria-label="Quick navigation" onClick={e => e.stopPropagation()} onKeyDown={e => {
    if (e.key === 'Escape') onClose();
    if (e.key === 'ArrowDown') { e.preventDefault(); setSelected(i => Math.min(i + 1, options.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setSelected(i => Math.max(i - 1, 0)); }
    if (e.key === 'Enter') { e.preventDefault(); choose(selected); }
    if (e.key === 'Tab') { e.preventDefault(); input.current?.focus(); }
  }}><div className="palette-search"><Search size={20} /><input ref={input} aria-label="Search pages and records" placeholder="Where would you like to go?" value={query} onChange={e => { setQuery(e.target.value); setSelected(0); }} /><button onClick={onClose} aria-label="Close search"><kbd>ESC</kbd></button></div><span className="palette-label">{query ? 'SEARCH RESULTS' : 'JUMP TO YOUR WORK'}</span><div className="palette-results">{options.map((o, i) => <button key={o.id} className={selected === i ? 'selected' : ''} onMouseEnter={() => setSelected(i)} onClick={() => choose(i)}><span className="palette-option-icon">{o.type === 'Navigate' ? <Command size={16} /> : <FileText size={16} />}</span><span>{o.title}<small>{o.type}</small></span><CornerDownLeft size={14} /></button>)}{!options.length && <p className="empty">No matching pages or records.</p>}</div><div className="palette-footer"><span><kbd>↑</kbd><kbd>↓</kbd> to navigate</span><span><kbd>↵</kbd> to open</span><span>RADMIO</span></div></section></div>;
}

export function WorkflowPending() {
  return <div className="workflow-pending" role="status" aria-live="polite"><div className="thinking-visual"><span /><span /><span /><Bot size={25} /></div><div><b>Your team is on it.</b><p>Retrieving knowledge and preparing a response.<br />Your lead, task, and approval will be saved together.</p><div className="indeterminate-track"><i /></div><small>Waiting for the server · no message will be sent</small></div></div>;
}

export function ProviderConnection({ configured }: { configured: boolean }) {
  const [state, setState] = useState<'idle' | 'testing' | 'ok' | 'error'>('idle'), [message, setMessage] = useState('');
  async function test() {
    setState('testing'); setMessage('');
    try { const res = await fetch('/api/provider', { method: 'POST' }); const data = await res.json(); if (!res.ok) throw new Error(data.error); setState('ok'); setMessage(`${data.model} · ${(data.latencyMs / 1000).toFixed(2)}s · Live sample request verified`); }
    catch (e) { setState('error'); setMessage(e instanceof Error ? e.message : 'Unable to test connection'); }
  }
  return <div className="provider-check"><button className="secondary" disabled={!configured || state === 'testing'} onClick={test}>{state === 'testing' ? <LoaderCircle size={15} className="spin" /> : state === 'ok' ? <Check size={15} /> : <Zap size={15} />}{state === 'testing' ? 'Testing connection…' : 'Test live connection'}</button><small>Uses one sample AI request. No customer data.</small>{message && <div role="status" className={state === 'ok' ? 'connection-result success' : 'connection-result failure'}>{message}</div>}</div>;
}
