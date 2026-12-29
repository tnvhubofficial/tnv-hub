import { useEffect, useState } from 'react';
import { getCollabActivities, getCollabRequests, getSentMessages } from '../../lib/adminService.js';
import { api } from '../../lib/api.js';
import { getToken } from '../../lib/session.js';

export default function ModuleOverview({ menu, go, collab, members }) {
  const [data, setData] = useState({});
  useEffect(() => {
    let active = true;
    const read = (key, request) =>
      request.then((res) => {
        if (active) setData((old) => ({ ...old, [key]: res.ok ? res.data[key] || [] : null }));
      });
    if (menu.id === 'collab') {
      read('requests', getCollabRequests());
      read('activities', getCollabActivities());
    }
    if (menu.id === 'messages') read('messages', getSentMessages());
    if (menu.id === 'certificates') read('templates', api('/api/certificates/templates', { token: getToken() }));
    return () => {
      active = false;
    };
  }, [menu.id]);
  const count = (list) => list?.length ?? (list === null ? 'Unavailable' : '…');
  const extra = {
    'collab-requests': count(data.requests),
    'collab-activities': count(data.activities?.filter((a) => a.activity_type === 'Event') ?? data.activities),
    'messages-compose': members.filter((m) => !m.blocked && m.status === 'approved').length,
    'messages-notices': count(data.messages),
    'certificates-issue': count(data.templates?.filter((t) => t.status !== 'PUBLISHED') ?? data.templates),
    'certificates-active': count(data.templates?.filter((t) => t.status === 'PUBLISHED') ?? data.templates)
  };
  const labels = {
    'members-active': 'Active',
    'members-blocked': 'Blocked',
    'collab-activities': 'Joint Events',
    'messages-compose': 'Active members',
    'certificates-issue': 'Draft templates'
  };
  const items = menu.items.filter((i) => i.id !== 'add-member' && i.id !== 'members-edits');
  if (menu.id === 'collab')
    items.unshift({ id: 'collab-total', label: 'Total Collaborations', count: collab.items.length });
  const recent = [...collab.items, ...(data.requests || []), ...(data.activities || [])]
    .sort((a, b) => String(b.updated_at || b.created_at).localeCompare(String(a.updated_at || a.created_at)))
    .slice(0, 6);
  return (
    <section className="space-y-4">
      <h2 className="text-xl font-extrabold text-brand-green-dark">{menu.label} overview</h2>
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
        {items.map((item) => {
          const total = item.id === 'collab-total';
          const Tag = total ? 'div' : 'button';
          return (
            <Tag
              key={item.tab || item.id}
              onClick={total ? undefined : () => go(item)}
              className={
                'text-left rounded-2xl border p-4 shadow-sm ' +
                (total
                  ? 'bg-brand-green-dark text-white'
                  : 'bg-white hover:border-brand-green text-brand-green-dark')
              }
            >
              <div className="text-xs font-semibold">{labels[item.id] || item.label}</div>
              <div className="font-display font-extrabold text-2xl my-2">
                {extra[item.id] ?? item.count ?? '—'}
              </div>
              {!total && <div className="text-xs font-bold">{labels[item.id] ? item.label : 'View'} →</div>}
            </Tag>
          );
        })}
      </div>
      {menu.id === 'collab' && (
        <div className="rounded-2xl bg-white border p-5">
          <h3 className="font-bold text-brand-green-dark">Recent partner activity</h3>
          {collab.status === 'unavailable' && <p role="alert">Partner applications unavailable.</p>}
          {!recent.length && <p className="py-3 text-sm">No recent activity.</p>}
          {recent.map((r, i) => (
            <button
              key={i}
              onClick={() =>
                go({
                  id: r.activity_type
                    ? 'collab-activities'
                    : r.subject
                      ? 'collab-requests'
                      : 'collab-' + (r.status || 'pending').toLowerCase()
                })
              }
              className="flex w-full flex-wrap gap-2 justify-between border-b py-3 text-sm text-left hover:text-brand-green"
            >
              <span>{[r.organisation_name, r.subject || r.title].filter(Boolean).join(' · ')}</span>
              <span>
                {r.status} · {String(r.updated_at || r.created_at || '').slice(0, 10)}
              </span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
