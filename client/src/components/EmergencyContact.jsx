import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { getToken } from '../lib/session.js';

export default function EmergencyContact({ memberId, tnvId }) {
  const [result, setResult] = useState(null);
  const query = tnvId ? 'tnv_id=' + encodeURIComponent(tnvId) : memberId ? 'id=' + encodeURIComponent(memberId) : '';
  const token = getToken();

  useEffect(() => {
    if (!token || !query) return;
    const controller = new AbortController();
    api('/api/emergency-contact?' + query, { token, signal: controller.signal }).then(res => {
      if (!controller.signal.aborted) {
        setResult(res.ok && res.data?.contact !== undefined ? { query, token, contact: res.data.contact } : null);
      }
    });
    return () => controller.abort();
  }, [query, token]);

  if (!token || result?.token !== token || result.query !== query) return null;
  const { relationship, phone } = result.contact ?? {};
  return (
    <section className="col-span-full min-w-0 rounded-xl border border-brand-green-tint bg-white p-4 text-left print:hidden">
      <h3 className="text-sm font-bold text-brand-green-dark">Emergency Contact</h3>
      <dl className="mt-2 grid gap-3 text-sm sm:grid-cols-2">
        <div><dt className="text-neutral-600">Relationship with Volunteer</dt>
          <dd className="break-words font-semibold text-neutral-ink">{relationship?.trim() || 'Not filled'}</dd></div>
        <div><dt className="text-neutral-600">Emergency Contact Number</dt>
          <dd className="font-semibold tabular-nums text-neutral-ink">{phone?.trim() || 'Not filled'}</dd></div>
      </dl>
      <p className="mt-2 text-xs text-neutral-600">Visible only to you and authorized admins.</p>
    </section>
  );
}
