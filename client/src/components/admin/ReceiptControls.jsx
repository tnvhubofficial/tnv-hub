import { useState, useEffect } from 'react';
import { api } from '../../lib/api.js';
import { getToken } from '../../lib/session.js';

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
