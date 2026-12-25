import { useState } from 'react';
import { ZONES, profileDistrict } from '../../data/districts';
import { formatPhoneDisplay } from '../../lib/phone';
import { Editor, History } from './Directory';
import AdminCollabOps from './AdminCollabOps';

const types = ['NGO / Trust', 'College / Institution', 'Corporate / CSR', 'Community Group'];
const tabs = [
  'Overview & Contacts',
  'Linked Volunteers',
  'Collaboration Requests',
  'Joint Events & Tasks',
];
const action = 'rounded-xl border px-3 py-2 font-bold text-xs disabled:opacity-50';
const field = 'rounded-xl border bg-white p-3 text-sm w-full min-w-0';
function group(type = '') {
  if (/college|institution|school|university/i.test(type)) return types[1];
  if (/company|corporate|csr/i.test(type)) return types[2];
  if (/community|association|club/i.test(type)) return types[3];
  return type;
}
export default function CollaborationReview(props) {
  const { data, status, master } = props;
  const [query, search] = useState('');
  const [type, setType] = useState('');
  const [area, setArea] = useState('');
  const [calls, setCalls] = useState('');
  const [selected, select] = useState('');
  const all = data.items.filter((o) => (o.status || 'pending') === status);
  const partner = all.find((o) => o.id === selected);
  const results = all.filter((o) => {
    const district = profileDistrict(o);
    return (
      (!type || type === group(o.category)) &&
      (!area || [district?.name, district?.zone].includes(area)) &&
      (!calls || Boolean(o.calls?.length) === (calls === 'logged')) &&
      [
        o.organisation_name,
        o.org_code,
        o.poc_name,
        o.contact_name,
        o.phone,
        o.poc_phone,
        o.org_phone,
        o.email,
        o.org_email,
        o.poc_email,
      ].some((v) =>
        String(v || '')
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
      )
    );
  });
  if (data.status !== 'ok')
    return (
      <p>
        {data.status === 'loading'
          ? 'Loading collaborations…'
          : 'Could not load collaboration applications.'}
      </p>
    );
  if (partner)
    return (
      <div className="space-y-4">
        <button className={action} onClick={() => select('')}>
          ← Active Partners
        </button>
        <Application {...props} app={partner} detail />
      </div>
    );
  return (
    <section className="space-y-4 text-brand-green-dark">
      <div className="rounded-2xl bg-white p-4 border space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <strong>
            {results.length} of {all.length} organisations
          </strong>
          {master && (
            <a
              className={action + ' bg-brand-yellow'}
              href="/register?type=institution&from=collaboration"
            >
              + Add Collaboration
            </a>
          )}
        </div>
        <input
          type="search"
          aria-label="Search collaborations"
          className={field}
          value={query}
          onChange={(e) => search(e.target.value)}
          placeholder="Organisation, Org ID, contact, phone or email"
        />
        <div className="grid sm:grid-cols-3 gap-2">
          <select
            className={field}
            aria-label="Organization Type"
            value={type}
            onChange={(e) => setType(e.target.value)}
          >
            <option value="">Organization Type · All</option>
            {[...new Set([...types, ...all.map((o) => group(o.category)).filter(Boolean)])].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <select
            className={field}
            aria-label="Zone / District"
            value={area}
            onChange={(e) => setArea(e.target.value)}
          >
            <option value="">Zone / District · All</option>
            {ZONES.map((z) => (
              <optgroup key={z.name} label={z.name}>
                <option value={z.name}>All {z.name}</option>
                {z.districts.map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </optgroup>
            ))}
          </select>
          <select
            className={field}
            aria-label="Call Status"
            value={calls}
            onChange={(e) => setCalls(e.target.value)}
          >
            <option value="">Call Status · All</option>
            <option value="none">Not Called Yet</option>
            <option value="logged">Call Logged</option>
          </select>
        </div>
      </div>
      {!results.length && <p className="p-6 text-center">No matching collaborations.</p>}
      {results.map((app) =>
        status === 'approved' ? (
          <button
            key={app.id}
            onClick={() => select(app.id)}
            className="w-full rounded-2xl border bg-white p-5 text-left hover:border-brand-green flex gap-3 items-center"
          >
            <span className="flex-1 break-words">
              <strong>{app.organisation_name}</strong>
              <small className="block">
                {app.org_code} · {app.district_name} · {app.member_count || 0} volunteers
              </small>
            </span>
            →
          </button>
        ) : (
          <Application key={app.id} {...props} app={app} />
        ),
      )}
    </section>
  );
}
function Application({
  app,
  detail,
  master,
  busy,
  decide,
  reload,
  openMembers,
  openMember,
  members,
  timeAgo,
}) {
  const [tab, setTab] = useState(0);
  const [expanded, expand] = useState(false);
  const [more, showMore] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const linked = members.filter((m) => m.ngo_id === app.id);
  const tags = Array.isArray(app.interests) ? app.interests : [];
  const count = app.calls?.length || 0;
  const disabled = busy === app.id;
  return (
    <article className="bg-white rounded-2xl border p-4 sm:p-6 shadow-sm space-y-4 text-brand-green-dark [overflow-wrap:anywhere]">
      <header className="flex flex-wrap gap-3 items-center">
        {app.logo ? (
          <img src={app.logo} alt="" className="w-12 h-12 object-contain rounded-xl" />
        ) : (
          <span className="bg-brand-green-tint rounded-xl w-12 h-12 grid place-items-center font-bold">
            {app.organisation_name?.[0]}
          </span>
        )}
        <div className="flex-1 min-w-[55%]">
          <h3 className="font-bold">
            {app.organisation_name || app.contact_name}{' '}
            <code className="inline-block bg-emerald-50 text-xs rounded-full px-2 py-1">
              {app.org_code}
            </code>
          </h3>
          <p className="text-xs text-neutral-600 mt-1">
            {[
              app.category,
              app.district_name,
              app.reg_number && 'Reg. ' + app.reg_number,
              app.created_at && 'Applied ' + timeAgo(app.created_at),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <button className={action} onClick={() => (detail ? setTab(1) : openMembers(app))}>
          View Members ({app.member_count ?? linked.length})
        </button>
      </header>
      {detail && (
        <nav className="flex flex-wrap gap-2">
          {tabs.map((name, i) => (
            <button
              key={name}
              aria-pressed={i === tab}
              className={action + (i === tab ? ' bg-brand-green text-white' : '')}
              onClick={() => setTab(i)}
            >
              {name}
            </button>
          ))}
        </nav>
      )}
      {tab === 1 ? (
        linked.length ? (
          linked.map((m) => (
            <button key={m.id} className="block text-sm underline" onClick={() => openMember(m)}>
              {m.full_name} · {m.tnv_id || m.status}
            </button>
          ))
        ) : (
          <p>No linked volunteers.</p>
        )
      ) : tab >= 2 ? (
        <AdminCollabOps key={tab} orgId={app.id} mode={tab === 2 ? 'requests' : 'activities'} />
      ) : (
        <>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 rounded-lg bg-neutral-bg p-3 text-xs">
            <div className="min-w-0">
              <dt className="text-[0.625rem] font-bold uppercase tracking-wider text-neutral-500">
                Organisation contact
              </dt>
              <dd className="flex flex-wrap gap-x-3">
                {(app.org_phone || app.phone) && (
                  <a
                    href={`tel:${app.org_phone || app.phone}`}
                    className="font-semibold text-blue-600 hover:underline"
                  >
                    {formatPhoneDisplay(app.org_phone || app.phone)}
                  </a>
                )}
                {(app.org_email || app.email) && (
                  <a
                    href={`mailto:${app.org_email || app.email}`}
                    className="font-semibold text-blue-600 hover:underline break-all"
                  >
                    {app.org_email || app.email}
                  </a>
                )}
                {app.website && (
                  <a
                    href={app.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-blue-600 hover:underline break-all"
                  >
                    {app.website}
                  </a>
                )}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[0.625rem] font-bold uppercase tracking-wider text-neutral-500">
                Point of contact
              </dt>
              <dd>
                <span className="font-semibold text-neutral-900">
                  {app.poc_name || app.contact_name}
                </span>
                {(app.poc_designation || app.designation) && (
                  <span className="text-neutral-600">, {app.poc_designation || app.designation}</span>
                )}
                <span className="flex flex-wrap gap-x-3">
                  {app.poc_phone && (
                    <a
                      href={`tel:${app.poc_phone}`}
                      className="font-semibold text-blue-600 hover:underline"
                    >
                      {formatPhoneDisplay(app.poc_phone)}
                    </a>
                  )}
                  {app.poc_email && (
                    <a
                      href={`mailto:${app.poc_email}`}
                      className="font-semibold text-blue-600 hover:underline break-all"
                    >
                      {app.poc_email}
                    </a>
                  )}
                </span>
              </dd>
            </div>
          </dl>

          <div className="flex gap-1 flex-wrap text-xs">
            {tags.slice(0, more ? undefined : 4).map((t) => (
              <span key={t} className="bg-brand-green-tint px-2 py-1 rounded-full">
                {t}
              </span>
            ))}
            {tags.length > 4 && (
              <button className="rounded-full border px-2" onClick={() => showMore(!more)}>
                {more ? 'Less' : '+' + (tags.length - 4) + ' more'}
              </button>
            )}
          </div>
          {app.proposal && (
            <div className="text-sm text-neutral-700">
              <p className={'whitespace-pre-line ' + (expanded ? '' : 'line-clamp-3')}>{app.proposal}</p>
              <button
                className="font-bold text-brand-green text-xs"
                aria-expanded={expanded}
                onClick={() => expand(!expanded)}
              >
                {expanded ? 'Show less ▴' : 'Read full proposal ▾'}
              </button>
            </div>
          )}
          {app.remarks && <p className="text-sm">{app.remarks}</p>}
          <History hideLog portfolio calls={app.calls} master={master} parent={app.id} reload={reload} />
          {confirm && (
            <div role="alert" className="bg-amber-50 p-3 rounded-xl text-sm">
              No verification call has been logged yet. Would you like to log a call first or approve
              anyway?
              <div className="flex gap-2 mt-2">
                <Editor
                  create
                  label="Log Call"
                  resource="portfolio-calls"
                  parent={app.id}
                  reload={() => {
                    setConfirm(false);
                    reload();
                  }}
                />
                <button className={action} disabled={disabled} onClick={() => decide(app, 'approved')}>
                  Approve anyway
                </button>
                <button onClick={() => setConfirm(false)}>Cancel</button>
              </div>
            </div>
          )}
          <footer className="flex flex-wrap gap-2 items-center justify-between border-t pt-3">
            <div className="flex gap-2 items-center">
              <Editor
                create
                label="Log Call"
                resource="portfolio-calls"
                parent={app.id}
                reload={() => {
                  setConfirm(false);
                  reload();
                }}
              />
              <span className="rounded-full bg-emerald-50 text-xs px-2 py-1">{count}</span>
              {master && <Editor resource="portfolio" row={app} reload={reload} />}
            </div>
            {(app.status || 'pending') === 'pending' && !confirm && (
              <div className="flex gap-2">
                <button
                  className={action + ' border-red-300 text-red-700'}
                  disabled={disabled}
                  onClick={() => {
                    const reason = window.prompt('Rejection reason (optional)');
                    if (reason !== null) decide(app, 'rejected', reason.trim());
                  }}
                >
                  Reject
                </button>
                <button
                  className={action + ' bg-brand-green text-white'}
                  disabled={disabled}
                  onClick={() => (count ? decide(app, 'approved') : setConfirm(true))}
                >
                  Approve Partner
                </button>
              </div>
            )}
          </footer>
        </>
      )}
    </article>
  );
}
