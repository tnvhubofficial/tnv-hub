import { useEffect, useState } from 'react';
import { day, dayCount, displayDate, membershipSummary, termLabel } from '../lib/membershipSummary.mjs';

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

export default function MembershipHighlights({ member }) {
  const m = membershipSummary(member, useIndiaDate());
  return <section aria-label="Registration and membership dates" className="grid gap-3 sm:grid-cols-2">
    <div className="rounded-2xl bg-brand-green-dark p-4 text-white">
      <h3 className="text-xs font-semibold text-emerald-100">Time with Tamil Nadu Volunteers</h3>
      <p className="my-1 text-2xl font-extrabold tabular-nums">{m.registeredDays == null ? 'Date unavailable' : dayCount(m.registeredDays)}</p>
      {m.registered && <p className="text-sm">Registered on {displayDate(m.registered)}</p>}
    </div>
    <div className={'rounded-2xl border p-4 ' + (m.paid ? termColour(m) : 'border-neutral-200 bg-neutral-50 text-neutral-700')}>
      <h3 className="text-xs font-semibold">{m.paid ? m.status : 'Membership'}</h3>
      <p className="my-1 text-xl font-extrabold tabular-nums">{!m.paid && m.pending ? 'Payment under review' : termLabel(m)}</p>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {(m.hubDate || m.oldPayment) && <span>Paid on {displayDate(m.hubDate || m.oldPayment)}</span>}
        {m.end && <span>{m.expired ? 'Expired on' : 'Valid until'} {displayDate(m.end)}</span>}
      </div>
      {m.pending && <p className="mt-1 text-sm font-semibold">Proof submitted{m.submitted && ' on ' + displayDate(m.submitted)}. Awaiting verification.</p>}
    </div>
  </section>;
}
