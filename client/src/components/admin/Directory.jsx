import { appointmentRoles, recommendedRole } from '../../../../server/lib/tnvRoles.mjs';
import MemberName from './MemberName.jsx';
import FeedbackForm from '../form/Feedback.jsx';
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { getToken } from '../../lib/session.js';

export async function directory(resource, method = 'GET', body) {
  const result = await api('/api/admin/directory/' + resource, { method, body, token: getToken() });
  if (!result.ok) throw new Error(result.data?.error || 'Could not save. Please retry.');
  return result.data;
}
const input = 'rounded-lg border border-neutral-300 bg-white p-2 text-xs min-w-0';
const action =
  'rounded-lg border border-brand-green/30 px-3 py-2 text-xs text-brand-green-dark font-bold hover:bg-brand-green-tint';

const local = (value) => {
  const d = value ? new Date(value) : new Date();
  return new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

export function Editor({
  resource,
  row = undefined,
  parent = '',
  reload,
  roles = [],
  create = false,
  label = '',
  removeOnly = false,
}) {
  row = row || {};
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const resourceName = resource === 'portfolio' ? 'Collaboration' : resource;
  const call = resource.endsWith('-calls');
  const fields = {
    roles: { label: 'Designation', min: 'Minimum score' },
    member: { full_name: 'Full name', address: 'Address', appointment_title: 'Appointment' },
    portfolio: { organisation_name: 'Organisation name', poc_name: 'Contact name' },
  };
  async function save(e, remove = false) {
    e.preventDefault();
    if (
      remove &&
      !window.confirm(
        'Delete ' +
          (row.label || row.organisation_name || label || 'this record') +
          '? This cannot be undone.',
      )
    )
      return;
    /** @type {Record<string,string|number>} */
    const data = remove
      ? {}
      : Object.fromEntries(Array.from(new FormData(e.currentTarget), ([k, v]) => [k, String(v)]));
    if ('min' in data) data.min = Number(data.min);
    for (const key of ['callback_at', 'created_at'])
      if (data[key]) data[key] = new Date(data[key]).toISOString();
    setBusy(true);
    try {
      const result = await directory(resource, remove ? 'DELETE' : create ? 'POST' : 'PATCH', {
        ...data,
        id: parent || row.id,
        call_id: call ? row.id : undefined,
      });
      setOpen(false);
      setMessage(remove ? 'Deleted' : 'Saved');
      await reload(result);
      return { ok: true };
    } catch (error) {
      setMessage(error.message);
      return { ok: false, error: error.message };
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className={action}
        disabled={busy}
        onClick={(e) => {
          setMessage('');
          if (removeOnly) save(e, true);
          else setOpen(true);
        }}
      >
        {label || (create ? 'Add' : 'Edit')}
      </button>
      {!open && message && (
        <span className="text-xs px-2" role="status">
          {message}
        </span>
      )}
      {open && (
        <div
          className="fixed inset-0 z-[150] flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={label || resourceName}
        >
          <FeedbackForm
            onSubmit={save}
            className="bg-white text-neutral-900 rounded-2xl p-5 grid gap-3 w-full max-w-md text-sm max-h-[90vh] overflow-auto"
          >
            <h3 className="font-bold">
              {create ? 'Add' : 'Edit'} {call ? 'call' : resourceName}
            </h3>
            {call ? (
              <>
                <label className="grid gap-1">
                  Outcome
                  <select className={input} name="status" defaultValue={row.status}>
                    {['Attending', 'Not Attending', 'Postponed', 'No Answer'].map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1">
                  Call time
                  <input
                    className={input}
                    name="created_at"
                    type="datetime-local"
                    required
                    defaultValue={local(row.created_at)}
                  />
                </label>
                <label className="grid gap-1">
                  Callback
                  <input
                    className={input}
                    name="callback_at"
                    type="datetime-local"
                    defaultValue={row.callback_at ? local(row.callback_at) : ''}
                  />
                </label>
                <label className="grid gap-1">
                  Remarks
                  <textarea
                    className={input}
                    name="notes"
                    rows={4}
                    maxLength={1000}
                    defaultValue={row.notes || row.note}
                  />
                </label>
              </>
            ) : (
              Object.entries(fields[resource]).map(([key, title]) => (
                <label className="grid gap-1" key={key}>
                  {title}
                  {key === 'appointment_title' ? (
                    <select className={input} name={key} defaultValue={row[key] || ''}>
                      <option value="">No appointment</option>
                      {[...new Set([...appointmentRoles, ...roles.map(r => r.label)])].map(label =>
                        <option key={label}>{label}</option>)}
                    </select>
                  ) : (
                    <input
                      className={input}
                      name={key}
                      defaultValue={row[key]}
                      required={key !== 'address'}
                      maxLength={key === 'label' ? 120 : 250}
                      type={key === 'min' ? 'number' : 'text'}
                      min="0"
                      max="16.5"
                      step="0.5"
                    />
                  )}
                </label>
              ))
            )}
            {message && <p role="alert">{message}</p>}
            <div className="flex gap-2">
              <button className={action} disabled={busy}>
                Save
              </button>
              <button className={action} type="button" onClick={() => setOpen(false)}>
                Cancel
              </button>
              {!create && resource !== 'member' && (
                <button
                  className="ml-auto text-rose-700"
                  disabled={busy}
                  type="button"
                  onClick={(e) => save(e, true)}
                >
                  Delete
                </button>
              )}
            </div>
          </FeedbackForm>
        </div>
      )}
    </>
  );
}

export function History({ calls = [], portfolio, hideLog, master, reload, parent }) {
  const sorted = [...calls].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const latest = sorted[0];
  return (
    <div className="space-y-2 text-xs text-neutral-800">
      {portfolio && !hideLog && (
        <Editor create label="Log Call" resource="portfolio-calls" parent={parent} reload={reload} />
      )}
      <details open={!portfolio}>
        <summary className="cursor-pointer font-semibold">
          Call history ({sorted.length}) ·{' '}
          {latest
            ? (latest.status || latest.outcome) + ' · ' + new Date(latest.created_at).toLocaleString('en-IN', { hour12: true })
            : 'No calls'}
        </summary>
        {sorted.map((c) => (
          <article key={c.id} className="border-b py-3 space-y-1">
            <b>{c.status || c.outcome}</b> · {new Date(c.created_at).toLocaleString('en-IN', { hour12: true })} ·{' '}
            {c.caller || c.admin_id}
            {c.callback_at && <p>Callback {new Date(c.callback_at).toLocaleString('en-IN', { hour12: true })}</p>}
            <p className="whitespace-pre-wrap">{c.notes || c.note}</p>
            {master && (
              <Editor
                label="Edit call"
                resource={portfolio ? 'portfolio-calls' : 'member-calls'}
                row={c}
                parent={parent}
                reload={reload}
              />
            )}
          </article>
        ))}
      </details>
    </div>
  );
}

export function Roster({ members, roles, open, call, master, setRoles }) {
  const [view, setView] = useState('');
  const [filters, set] = useState(/** @type {Record<string,string>} */ ({}));
  const district = (a) => a.volunteering_district || a.district_name;
  const status = (a) => a.application_status || a.status || 'pending';
  const evaluation = (a) =>
    Number(a.scored_count) >= 16 ? 'Complete' : a.scored_count ? 'Partial' : 'Unscored';
  const role = (a) =>
    a.appointment_title ||
    (a.scored_count ? recommendedRole(a.total_score) : a.preferred_designation || 'Unassigned');
  const labels = [...new Set([...roles.map((r) => r.label), ...members.map(role)])];
  const update = (k) => (e) => set({ ...filters, [k]: e.target.value });
  const values = { Role: role, District: district, Evaluation: evaluation, Approval: status };
  const rows = members
    .filter(
      (a) =>
        Object.entries(values).every(([k, f]) => !filters[k] || filters[k] === f(a)) &&
        [a.full_name, a.tnv_id, a.phone, a.email, a.assembly_constituency]
          .join(' ')
          .toLowerCase()
          .includes((filters.Search || '').toLowerCase()) &&
        (!filters.Min || (a.scored_count && +a.total_score >= +filters.Min)) &&
        (!filters.Max || (a.scored_count && +a.total_score <= +filters.Max)),
    )
    .sort((a, b) =>
      filters.Sort === 'Score'
        ? (b.total_score ?? -1) - (a.total_score ?? -1)
        : String(a.full_name).localeCompare(b.full_name),
    );
  const table = (list) => (
    <div className="overflow-auto max-h-96">
      <table className="w-full text-left text-xs">
        <thead>
          <tr>
            {['Candidate', 'Designation', 'Interview', 'Approval', 'Open'].map((x) => (
              <th className="p-2" key={x}>
                {x}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {list.map((a) => (
            <tr key={a.id} className="border-t">
              <td className="p-2">
                <b><MemberName person={a} memberId={a.id} /></b>
                <br />
                {district(a)}
              </td>
              <td>
                <span
                  className="rounded bg-brand-green-tint text-brand-green-dark px-1"
                  data-role={roles.find((r) => r.label === role(a))?.id}
                >
                  {role(a)}
                </span>
              </td>
              <td>
                {evaluation(a)} {a.total_score ?? ''}
              </td>
              <td>{status(a)}</td>
              <td className="flex flex-wrap gap-2 py-2 text-brand-green-dark font-semibold">
                {[
                  ['Profile', 'dossier'],
                  ['Scoresheet', 'evaluation'],
                  ['Call Logs', 'calls'],
                  ['Appointment & Approval', 'appointment'],
                ].map(([name, id]) => (
                  <button key={id} type="button" onClick={() => (id === 'calls' ? call(a) : open(a, id))}>
                    {name}
                  </button>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  const reload = (data) => setRoles(data.roles);
  return (
    <section className="bg-white rounded-xl border p-4 space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {['Show Roles', 'All Candidates'].map((v, i) => (
          <button
            type="button"
            key={v}
            aria-expanded={view === v}
            className={
              'p-4 text-left rounded-xl border font-bold ' +
              (view === v ? 'bg-brand-green text-white' : 'text-brand-green-dark')
            }
            onClick={() => {
              setView(view === v ? '' : v);
              if (view !== v)
                setTimeout(
                  () =>
                    document.getElementById('candidate-directory')?.scrollIntoView({ behavior: 'smooth' }),
                  50,
                );
            }}
          >
            {v} · {i ? members.length : roles.length}
            <span className="float-right">{view === v ? '−' : '+'}</span>
          </button>
        ))}
      </div>
      {master && (
        <details>
          <summary className="text-sm cursor-pointer">Manage designations</summary>
          <p className="text-xs text-neutral-600">Custom designations are available for manual appointments. Interview recommendations use the seven TNV selection bands.</p>
          {roles.map((r) => (
            <div className="flex gap-2 justify-between items-center text-xs py-1" key={r.id}>
              {r.min}+ · {r.label}
              <Editor resource="roles" row={r} reload={reload} />
            </div>
          ))}
          <Editor create resource="roles" label="Add designation" reload={reload} />
        </details>
      )}
      {view && (
        <div id="candidate-directory" className="space-y-3 scroll-mt-24">
          <div className="grid gap-2 sm:grid-cols-4">
            {['Search', 'Min', 'Max'].map((k) => (
              <input
                key={k}
                className={input}
                aria-label={k}
                placeholder={k}
                type={k === 'Search' ? 'search' : 'number'}
                step="0.5"
                min="0"
                max="16.5"
                value={filters[k] || ''}
                onChange={update(k)}
              />
            ))}
            {Object.entries({ ...values, Sort: null }).map(([k, f]) => (
              <select aria-label={k} key={k} className={input} value={filters[k] || ''} onChange={update(k)}>
                <option value="">{f ? k : 'Sort by name'}</option>
                {(f
                  ? k === 'Role'
                    ? labels
                    : [...new Set(members.map(f).filter(Boolean))].sort()
                  : ['Score']
                ).map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            ))}
            <button className={action} onClick={() => set({})}>
              Clear filters
            </button>
          </div>
          <p className="text-sm">{rows.length} candidates</p>
          {view === 'All Candidates'
            ? table(rows)
            : labels
                .filter((l) => !filters.Role || filters.Role === l)
                .map((l) => {
                  const group = rows.filter((a) => role(a) === l);
                  return (
                    <details key={l} className="rounded-xl border p-3">
                      <summary className="cursor-pointer text-sm font-bold">
                        {l} · {group.length} ({Math.round((group.length * 100) / (rows.length || 1))}%)
                        <span className="block text-xs font-normal">
                          {[...new Set(group.map(status))]
                            .map((s) => s + ' ' + group.filter((a) => status(a) === s).length)
                            .join(' · ')}
                        </span>
                        <progress
                          className="w-full accent-green-700"
                          value={group.length}
                          max={rows.length || 1}
                        />
                      </summary>
                      {table(group)}
                    </details>
                  );
                })}
        </div>
      )}
    </section>
  );
}
