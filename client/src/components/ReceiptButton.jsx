import { useState } from 'react';
import { api } from '../lib/api.js';
import { getToken } from '../lib/session.js';

export default function ReceiptButton({ number, children, onClick, ...props }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function download(event) {
    if (!number) return onClick?.(event);
    setBusy(true);
    const res = await api('/api/receipts/' + encodeURIComponent(number) + '.pdf', { token: getToken() });
    setBusy(false);
    setFailed(!res.ok || !(res.data instanceof Blob));
    if (!res.ok || !(res.data instanceof Blob)) return;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(res.data);
    link.download = number.replace('/', '-') + '.pdf';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  }
  return <>
    <button {...props} type="button" disabled={busy} aria-busy={busy} onClick={download}>{children}</button>
    {failed && <span role="alert" className="block text-xs text-red-700">Could not download receipt. Please retry.</span>}
  </>;
}
