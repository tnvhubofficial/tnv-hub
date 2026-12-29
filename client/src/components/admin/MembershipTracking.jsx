import { useMemo, useState } from 'react';
import { dayCount, displayDate, membershipSummary, termLabel, trackingGroups } from '../../lib/membershipSummary.mjs';
import { termColour, useIndiaDate } from '../MembershipHighlights.jsx';
import NumberedPages from './NumberedPages.jsx';

const filters = [
  ['all','All memberships'], ['active','Active Membership'], ['month','Expiring in 30 Days'],
  ['week','Expiring in 7 Days'], ['expired','Membership Expired'], ['pending','Renewal Pending'],
  ['undated','Date missing']
];
const size = 20;
const source = p => p.registered_on_previous_site ? 'Previous website' : 'TNV Hub';
const showDate = date => date ? displayDate(date) : '—';
const listLabels = keys => filters.filter(([key]) => key !== 'all' && keys.includes(key)).map(([,label]) => label);

function matchesVolunteer(p, needle) {
  if ([p.full_name,p.username,p.phone,p.email,p.district_name,p.tnv_id]
    .some(value => String(value ?? '').toLowerCase().includes(needle))) return true;
  if (!/^[+()\d\s-]+$/.test(needle)) return false;
  const digits = needle.replace(/\D/g,'').replace(/^91(?=\d{10}$)/,'');
  return !!digits && String(p.phone ?? '').replace(/\D/g,'').includes(digits);
}

async function exportMembers(rows, filter, today) {
  const XLSX = await import('xlsx');
  const date = value => value ? (Date.parse(value) / 86400000 + 25569) : null;
  const data = rows.map(({p,m})=>({
    'Volunteer':p.full_name || p.username, 'Mobile':String(p.phone || ''), 'Email':p.email,
    'TNV ID':p.tnv_id, 'District':p.district_name, 'Registration source':source(p),
    'Status':m.status, 'Time to renewal':termLabel(m),
    'Registered on':date(m.registered), 'Days registered':m.registeredDays,
    'Previous payment':date(m.oldPayment), 'Previous expiry':date(m.oldEnd),
    'Hub payment':date(m.hubDate), 'Expiry date':date(m.end),
    'Days left':m.days!==null ? Math.max(m.days,0) : null,
    'Days overdue':m.days!==null ? Math.max(-m.days,0) : null,
    'Renewal proof submitted':date(m.renewing && m.submitted), 'As of (IST)':date(today),
    'Membership lists':listLabels(trackingGroups(m)).join(', ') || 'No verified membership'
  }));
  const sheet = XLSX.utils.json_to_sheet(data);
  for (const key of ['I','K','L','M','N','Q','R']) {
    for (let i=2;i<=rows.length+1;i++) if (sheet[key+i]) sheet[key+i].z='dd/mm/yyyy';
  }
  sheet['!cols']=[30,18,38,20,22,24,38,26,18,18,22,20,18,18,14,18,28,18,60].map(wch=>({wch}));
  sheet['!autofilter']={ref:sheet['!ref']};
  const book=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book,sheet,'Membership Tracking');
  XLSX.writeFile(book,'Membership-'+filter+'-'+today+'.xlsx');
}

export default function MembershipTracking({ members, open, loading, error, refresh }) {
  const today=useIndiaDate();
  const [filter,setFilter]=useState('all');
  const [query,setQuery]=useState('');
  const [page,setPage]=useState(1);
  const [exportError,setExportError]=useState(false);
  const [exporting,setExporting]=useState(false);
  const entries=useMemo(()=>members.map(p=>{
    const m=membershipSummary(p,today);
    return {p,m,keys:trackingGroups(m)};
  }).sort((a,b)=>
    (a.m.end || '9999').localeCompare(b.m.end || '9999') ||
    String(a.p.full_name).localeCompare(String(b.p.full_name))),[members,today]);
  const needle=query.trim().toLowerCase();
  const rows=entries.filter(({p,keys})=>needle ? matchesVolunteer(p,needle) : keys.includes(filter));
  const current=Math.min(page,Math.max(1,Math.ceil(rows.length/size)));
  const download=async()=>{
    setExportError(false);
    setExporting(true);
    try { await exportMembers(rows,needle ? 'search' : filter,today); }
    catch { setExportError(true); }
    finally { setExporting(false); }
  };
  if (loading) return <p role="status" className="py-8 text-center">Loading memberships…</p>;
  if (error) return <div role="alert">Memberships could not be loaded. <button className="underline" onClick={refresh}>Try again</button></div>;
  return <section aria-label="Membership Tracking" className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="font-display text-xl font-bold text-brand-green-dark">Membership Tracking</h2>
        <p className="mt-1 text-sm text-neutral-600">Verified memberships as of {displayDate(today)} (IST), earliest expiry first.</p>
      </div>
      <button type="button" onClick={download} disabled={exporting || !rows.length}
        className="rounded-xl bg-brand-green px-4 py-2.5 font-bold text-sm text-white disabled:opacity-50">
        {exporting?'Preparing Excel…':'Download Excel ('+rows.length+')'}
      </button>
    </div>
    {exportError && <p role="alert" className="text-red-800">Unable to download Excel. Please try again.</p>}
    <div role="search" aria-label="Membership Tracking" className="rounded-xl border border-neutral-200 bg-white p-4">
      <label htmlFor="membership-search" className="block text-sm font-bold text-brand-green-dark">Find a volunteer across all lists</label>
      <div className="mt-2 flex items-center gap-3">
        <input id="membership-search" type="search" className="min-w-0 flex-1 rounded-xl border border-neutral-300 px-3 py-2 text-sm"
          placeholder="Name, mobile, email, TNV ID or district" value={query} onChange={e=>{setQuery(e.target.value);setPage(1);}}/>
        {query && <button type="button" className="text-sm font-bold text-brand-green-dark underline"
          onClick={()=>{setQuery('');setPage(1);}}>Clear</button>}
      </div>
    </div>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
      {filters.map(([key,label])=>{
        const count=entries.filter(e=>e.keys.includes(key)).length;
        if (key==='undated' && !count && filter!==key) return null;
        const selected=!needle && key===filter;
        return <button type="button" key={key} aria-pressed={selected} onClick={()=>{setQuery('');setFilter(key);setPage(1);}}
          className={'flex flex-col gap-1 rounded-xl border px-3 py-3 text-left text-xs font-semibold focus-visible:ring-2 focus-visible:ring-brand-green '+
            (selected?'bg-brand-green-dark text-white border-brand-green-dark':'bg-white border-neutral-200 hover:border-brand-green text-neutral-700')}>
          <span className={'text-2xl font-extrabold tabular-nums '+(!selected && key==='expired'?'text-rose-800':'')}>{count}</span>{label}
        </button>;
      })}
    </div>
    <p className="text-xs text-neutral-600">The 30-day window includes the next 7 days. Expired memberships include those due today. Check pending renewals before requesting another payment.</p>
    <div className="rounded-2xl border border-neutral-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <h3 aria-live="polite" className="font-bold text-brand-green-dark">{needle ? 'Matching volunteers' : filters.find(([key])=>key===filter)[1]} ({rows.length})</h3>
      </div>
      {!rows.length ? <p className="p-8 text-center text-sm text-neutral-600">{needle ? 'No volunteers found. Try another name, mobile number or email.' : 'No memberships match this selection.'}</p> :
        <ul className="divide-y divide-neutral-100 border-t border-neutral-100">
          {rows.slice((current-1)*size,current*size).map(({p,m,keys})=>
            <li key={p.id} className="grid gap-3 p-4 text-sm sm:grid-cols-2 xl:grid-cols-[1.3fr_1fr_1fr_1fr] xl:items-center">
              <div className="min-w-0 break-words">
                <button type="button" onClick={()=>open(p)} className="text-left font-bold text-brand-green-dark underline underline-offset-2">{p.full_name || p.username}</button>
                <p>{p.phone}</p><p className="text-xs text-neutral-600">{p.email}</p>
                <p className="mt-1 text-xs text-neutral-600">{[p.tnv_id,p.district_name,source(p)].filter(Boolean).join(' · ')}</p>
                {needle && <div className="mt-2 flex flex-wrap gap-1 text-xs font-semibold">
                  {keys.length ? listLabels(keys).map(label=>
                    <span key={label} className="rounded-md bg-emerald-50 px-2 py-1 text-brand-green-dark">{label}</span>
                  ) : <span className="text-neutral-600">Outside membership lists</span>}
                </div>}
              </div>
              <div className="space-y-1 text-xs"><p>Registered on {showDate(m.registered)}</p>
                {m.registeredDays!=null && <p className="font-bold">{dayCount(m.registeredDays)} with TNV</p>}
                {m.previous && <p>Previous payment {showDate(m.oldPayment)}</p>}
                {m.previous && m.hubDate && <p>Previous expiry {showDate(m.oldEnd)}</p>}
              </div>
              <div className="space-y-1 text-xs">
                {m.hub && <p>Hub payment {showDate(m.hubDate)}</p>}
                {m.paid && <p className="font-semibold">{m.expired?'Expired on':'Valid until'} {showDate(m.end)}</p>}
                {m.pending && m.submitted && <p>Proof submitted {showDate(m.submitted)}</p>}
              </div>
              <div className={'rounded-xl border p-3 '+termColour(m)}>
                <p className="text-lg font-extrabold tabular-nums">{termLabel(m)}</p>
                <p className="text-xs font-semibold">{m.status}</p>
              </div>
            </li>)}
        </ul>}
      {!!rows.length && <NumberedPages page={current} total={rows.length} size={size} onPage={setPage}/>}
    </div>
  </section>;
}
