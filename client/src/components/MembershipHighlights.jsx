import { useEffect, useRef, useState } from 'react';
import { day, displayDate, termLabel } from '../lib/membershipSummary.mjs';

export function useIndiaDate() {
  const [today, setToday] = useState(() => day(new Date()));
  useEffect(() => {
    const refresh = () => setToday(day(new Date()));
    const timer = setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, []);
  return today;
}

export function termColour(m) {
  if (m.renewing) return 'border-sky-200 bg-sky-50 text-sky-900';
  if (m.expired) return 'border-rose-200 bg-rose-50 text-rose-900';
  if (m.days === null || m.days <= 30) return 'border-amber-200 bg-amber-50 text-amber-950';
  return 'border-emerald-200 bg-emerald-50 text-emerald-900';
}

export function MembershipExpiryDialog({ summary: m, visible = true, memberName, onOpen }) {
  const dialog = useRef(null);
  const [dismissed, setDismissed] = useState(false);
  const show = visible && m.expired && !dismissed;
  useEffect(() => {
    if (!show) return;
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, [show]);
  if (!show) return null;
  const dismiss = () => setDismissed(true);
  return <dialog ref={dialog} role="dialog" aria-labelledby="membership-expiry-title" aria-describedby="membership-expiry-info"
    className="m-auto w-[min(92vw,26rem)] rounded-2xl bg-white p-6 text-neutral-900 shadow-xl backdrop:bg-black/50"
    onCancel={dismiss} onClick={e=>{if(e.target===dialog.current) dismiss();}}>
    <h2 id="membership-expiry-title" className="font-display text-xl font-bold text-rose-800">Membership expired</h2>
    <div id="membership-expiry-info" className="mt-2 space-y-2 text-sm">
      <p>{onOpen ? 'Your membership' : memberName ? memberName + '’s membership' : 'This membership'} expired on {displayDate(m.end)}.</p>
      <p className="font-bold">{termLabel(m)}</p>
      {m.renewing && <p>Renewal proof is awaiting verification. No further payment is needed now.</p>}
    </div>
    <div className="mt-5 flex flex-wrap justify-end gap-2 text-sm font-bold">
      <button type="button" className="rounded-xl border border-neutral-300 px-4 py-2" onClick={dismiss}>Close</button>
      {onOpen && <button type="button" className="rounded-xl bg-brand-green-dark px-4 py-2 text-white"
        onClick={()=>{dismiss();onOpen();}}>{m.renewing ? 'View payment status' : 'Membership & Renewal'}</button>}
    </div>
  </dialog>;
}
