import MemberName from './MemberName.jsx';
import { useState, useEffect } from 'react';
import { api } from '../../lib/api.js';
import { getToken } from '../../lib/session.js';
import { exportReceipts } from './receiptExport.js';

const settingsUrl = '/api/admin/receipt-settings';

export function ReceiptSettings() {
  const [note, setNote] = useState(null);
  const [message, setMessage] = useState('');
  useEffect(() => {
    api(settingsUrl, { token: getToken() }).then(res => {
      if (res.ok) setNote(res.data.taxFooterNote);
      else setMessage('Could not load receipt settings.');
    });
  }, []);
  async function save() {
    const res = await api(settingsUrl, { method: 'POST', token: getToken(), body: { taxFooterNote: note } });
    setMessage(res.ok ? 'Receipt settings saved.' : 'Could not save receipt settings.');
  }
  return <section className="rounded-xl bg-white p-5 text-sm">
    <label className="block font-semibold">Approved receipt footer note
      <textarea className="mt-2 block w-full rounded-lg border p-3 font-normal" maxLength={200} disabled={note === null}
        value={note ?? ''} onChange={e => { setNote(e.target.value); setMessage(''); }} />
    </label>
    <p className="my-2 text-neutral-600">Printed only on receipts with complete PAN and bank details. Leave blank to hide.</p>
    <button type="button" className="btn-register px-4 py-2" disabled={note === null} onClick={save}>Save settings</button>
    <p role="status">{message}</p>
  </section>;
}

export function MembershipFiling() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(false);
  async function toggle(e) {
    if (!e.currentTarget.open) return;
    setError(false);
    setRows(null);
    const res = await api('/api/membership-receipts?filing=1', { token: getToken() });
    if (res.ok) setRows(res.data.receipts);
    else setError(true);
  }
  return <details className="mb-4 text-sm" onToggle={toggle}>
    <summary className="cursor-pointer font-semibold">Tax Details Provided</summary>
    {error ? 'Could not load receipts.' : !rows ? 'Loading…' : !rows.length ? 'No matching payments.' : <>
      <button type="button" className="my-2 rounded-lg border px-3 py-2" onClick={() => exportReceipts(rows)}>Export CSV ({rows.length})</button>
      <ul className="max-h-48 overflow-auto">{rows.map(r => <li key={r.receipt_no}>{r.receipt_no} · <MemberName person={r} lookup>{r.donor_name}</MemberName> · ₹{r.amount}</li>)}</ul>
    </>}
  </details>;
}
