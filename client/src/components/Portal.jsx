import MemberName from './admin/MemberName.jsx';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.js';
import { getToken } from '../lib/session.js';
import usePolling from '../lib/usePolling.js';
import { ZONES } from '../data/districts.js';
import registration from '../data/registrationOptions.json';

const input = 'mt-1 w-full rounded-xl border border-neutral-300 bg-white p-2.5 text-sm font-normal text-neutral-900';
const button = 'rounded-xl bg-brand-yellow px-4 py-2.5 text-sm font-bold text-neutral-900 hover:bg-amber-400 disabled:opacity-60';
const post = (url, body) => api(url, { method: 'POST', token: getToken(), body });

export function Count({ count, tasks = false }) {
  if (!count) return null;
  const label = count + (tasks ? ' new assigned task' : ' unread notification') + (count === 1 ? '' : 's');
  return <span aria-label={label} title={label} className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#22c55e] px-1 text-xs font-extrabold text-green-950">{count > 99 ? '99+' : count}</span>;
}

export function Tabs({ labels, value, onChange, count, pending }) {
  return <div className="flex flex-wrap gap-1 rounded-xl bg-neutral-100 p-1">
    {labels.map((name, i) => <button key={name} type="button" aria-pressed={name === value}
      onClick={() => onChange(name)} className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold text-neutral-700 hover:bg-white aria-pressed:bg-brand-green aria-pressed:text-white">
      {name}{i === 0 && <Count tasks count={count} />}
      {i === 1 && pending != null && <span className="rounded-full bg-amber-300 px-2 text-green-950">{pending}</span>}
    </button>)}
  </div>;
}

export function TaskProposal({ onCreated }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    const res = await post('/api/tasks/proposals', Object.fromEntries(new FormData(e.currentTarget)));
    setBusy(false);
    if (!res.ok) return setError(res.data?.error || 'Could not submit task. Try again.');
    setError('');
    setOpen(false);
    onCreated();
  }
  return <div>
    <button className={button} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Cancel' : '+ Propose Task'}</button>
    {open && <form onSubmit={submit} className="mt-4 grid gap-4 rounded-2xl border border-brand-green-tint p-4 text-xs font-bold sm:grid-cols-2">
      <label>Title<input className={input} name="title" required minLength={3} maxLength={160} /></label>
      <label>District / Wing<input className={input} name="department" required maxLength={120} /></label>
      <label className="sm:col-span-2">Description<textarea className={input} name="description" required minLength={5} maxLength={4000} /></label>
      <label>Priority<select className={input} name="priority" defaultValue="MEDIUM">{['LOW','MEDIUM','HIGH','URGENT'].map(p => <option key={p}>{p}</option>)}</select></label>
      <label>Due date and time<input className={input + ' min-w-0'} type="datetime-local" name="deadline" required /></label>
      <label>Preferred visibility<select className={input} name="visibility"><option value="public">Public (All Volunteers)</option><option value="individual">Individual (Admin assigns)</option></select></label>
      <button disabled={busy} className={button + ' self-end'}>Submit for approval</button>
      {error && <p role="alert" className="text-red-700">{error}</p>}
    </form>}
  </div>;
}

export function TaskSummary({ task, request }) {
  return <article className="space-y-2 break-words rounded-2xl border border-brand-green-tint bg-white p-5 text-sm">
    {request && <span className="inline-block rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-950">
      {{ pending_approval: 'Pending Admin Approval', approved: 'Approved', rejected: 'Rejected' }[task.approvalStatus]}
    </span>}
    <h3 className="font-display font-bold text-brand-green-dark">{task.title}</h3>
    <p className="whitespace-pre-wrap">{task.description}</p>
    <p className="text-xs text-neutral-600">{task.department} · {task.priority} · Due {new Date(task.deadline).toLocaleString('en-IN')} · {task.visibility}</p>
    {task.rejection_reason && <p className="text-red-800">Admin note — {task.rejection_reason}</p>}
    {task.links?.map(link => <a key={link.url} className="block underline" href={link.url}>{link.title || link.url}</a>)}
  </article>;
}

export function AnnouncementForm({ members }) {
  const [audience, setAudience] = useState('all');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function submit(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    if (audience === 'individual' && !data.has('targetUserIds')) return setMessage('Choose at least one volunteer.');
    setBusy(true);
    const res = await post('/api/notifications', { ...Object.fromEntries(data), targetDistrict: Number(data.get('targetDistrict')), targetUserIds: data.getAll('targetUserIds') });
    setBusy(false);
    setMessage(res.ok ? 'Published to the volunteer portal.' : res.data?.error || 'Could not publish. Try again.');
    if (res.ok) { form.reset(); setAudience('all'); }
  }
  return <details className="rounded-2xl border border-brand-green-tint bg-white p-5 text-brand-green-dark">
    <summary className="cursor-pointer font-bold">Send Announcement</summary>
    <form onSubmit={submit} className="mt-4 grid gap-3 text-xs font-bold sm:grid-cols-2">
      <label>Type<select className={input} name="type"><option value="announcement">Announcement</option><option value="feature_update">Feature update</option></select></label>
      <label>Audience<select className={input} name="audience" value={audience} onChange={e => setAudience(e.target.value)}>
        <option value="all">All volunteers</option><option value="zone">Zone</option><option value="district">District</option><option value="individual">Individual</option>
      </select></label>
      {audience === 'zone' && <label>Zone<select className={input} name="targetZone">{ZONES.map(z => <option key={z.name}>{z.name}</option>)}</select></label>}
      {audience === 'district' && <label>District<select className={input} name="targetDistrict">{registration.districts.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>}
      {audience === 'individual' && (
        <fieldset className="max-h-48 space-y-2 overflow-auto rounded-xl border p-3">
          <legend>Volunteers</legend>
          {members.map(m => (
            <label key={m.id} className="flex items-center gap-2">
              <input type="checkbox" name="targetUserIds" value={m.id} />
              <span><MemberName person={m} memberId={m.id} /> · {m.email}</span>
            </label>
          ))}
        </fieldset>
      )}
      <label>Title<input name="title" className={input} required maxLength={160} /></label>
      <label>Portal link (optional)<input name="actionUrl" className={input} placeholder="/events" /></label>
      <label className="sm:col-span-2">Message<textarea name="body" className={input} required maxLength={4000} /></label>
      <button className={button} disabled={busy}>Publish to portal</button>
      <p role="status">{message}</p>
    </form>
  </details>;
}

export function useInbox() {
  const [items, setItems] = useState([]);
  const [error, setError] = useState('');
  const revision = useRef(0);
  const pending = useRef(new Set());
  async function refresh() {
    if (pending.current.size) return;
    const current = revision.current;
    const res = await api('/api/notifications', { token: getToken() });
    if (revision.current !== current) return;
    if (res.ok) setItems(res.data.items || []);
    setError(res.ok ? '' : 'Unable to load notifications.');
  }
  useEffect(() => { refresh(); }, []);
  usePolling(refresh, 30000);
  async function mark(ids) {
    const selected = new Set(ids.filter(id => !pending.current.has(id)));
    if (!selected.size) return;
    revision.current++;
    selected.forEach(id => pending.current.add(id));
    const update = isRead => setItems(old => old.map(n => selected.has(n.id) ? { ...n, isRead } : n));
    update(true);
    setError('');
    const res = await post('/api/notifications/read', { ids: [...selected] });
    selected.forEach(id => pending.current.delete(id));
    if (!res.ok) {
      update(false);
      setError('Could not mark as read. Try again.');
    }
  }
  return { items, mark, error };
}

const filters = { All: null, Announcements: ['announcement'], Updates: ['feature_update', 'approval_update', 'task_assigned'], Messages: ['email_mirror'] };

export function Notifications({ inbox: { items, mark, error }, compact = false }) {
  const [filter, setFilter] = useState('All');
  const unread = items.filter(n => !n.isRead).map(n => n.id);
  const visible = compact ? items.slice(0, 5) : items.filter(n => !filters[filter] || filters[filter].includes(n.type));
  const feed = <div className="space-y-4 rounded-2xl bg-white p-4 text-sm text-neutral-800">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-display text-lg font-bold text-brand-green-dark">Notifications</h2>
      <button disabled={!unread.length} className="text-xs font-bold text-brand-green disabled:opacity-50" onClick={() => mark(unread)}>Mark all as read</button>
    </div>
    {!compact && <Tabs labels={Object.keys(filters)} value={filter} onChange={setFilter} />}
    {error && <p role="alert" className="text-red-800">{error}</p>}
    {!visible.length && !error && <p>No notifications here yet.</p>}
    {visible.map(n => <article key={n.id} className={'space-y-1 break-words rounded-xl p-3 ' + (n.isRead ? 'bg-neutral-50' : 'bg-emerald-50')}>
      <p className="text-xs text-neutral-600">{new Date(n.createdAt).toLocaleString('en-IN')} · {n.type.replaceAll('_',' ')}</p>
      <h3 className="font-bold">{n.title}</h3>
      <p className="whitespace-pre-wrap">{n.body}</p>
      <div className="flex gap-4 text-xs font-bold text-brand-green">
        {n.actionUrl && <Link to={n.actionUrl} onClick={() => !n.isRead && mark([n.id])}>Open →</Link>}
        {!n.isRead && <button onClick={() => mark([n.id])}>Mark as read</button>}
      </div>
    </article>)}
    {compact && <Link className="block text-center font-bold text-brand-green" to="/notifications">View All</Link>}
  </div>;
  if (!compact) return feed;
  return <>
    <button popovertarget="portal-inbox" aria-label={'Notifications, ' + unread.length + ' unread'} className="relative rounded-full p-2 text-brand-green hover:bg-emerald-50">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>
      <span className="absolute -right-1 -top-1"><Count count={unread.length} /></span>
    </button>
    <div popover="auto" id="portal-inbox" className="fixed inset-auto right-2 top-16 m-0 max-h-[75dvh] w-96 max-w-[95vw] overflow-auto rounded-2xl border border-brand-green-tint shadow-xl" onClick={e => { if (e.target.closest('a')) e.currentTarget.hidePopover(); }}>{feed}</div>
  </>;
}
