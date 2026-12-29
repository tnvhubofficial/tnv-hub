import { useEffect, useMemo, useState } from 'react';
import { profileDistrict } from '../../data/districts.js';
import { api } from '../../lib/api.js';
import { getToken } from '../../lib/session.js';
import { getDonationsList, getCoordinatorDonations, getRecurringPledges } from '../../lib/donationService.js';
import { DeskModal, ReviewModal, deliveryLabel } from './AdminVisitorDonations.jsx';
import ReceiptButton from '../ReceiptButton.jsx';
import PaymentFilterBar from './PaymentFilterBar.jsx';
import { paymentState } from './PaymentReview.jsx';
import { day, filterRows, ledger, statuses, types } from './paymentLedger.mjs';
import { inr, StatGrid, Badge, btn } from './donations/ui.jsx';

export const paymentTabs = {
  payments: 'All Payments',
  membership: '₹365 Payment Tracking',
  memberDonations: 'Member Donations',
  visitorDonations: 'Visitor Donations',
  donationReceipts: 'Donation & Membership Receipts',
  collections: 'Other Collections'
};
export const collectionTabs = {
  crowdfunding: 'Crowdfunding',
  coordinatorDonations: 'Coordinator Collections',
  autoPay: 'Recurring Pledges',
  programmes: 'Food & Tree Planting',
  otherDonations: 'In-Kind Gifts',
  beneficiaries: 'Beneficiaries Register'
};
export const paymentNav = { ...paymentTabs, ...collectionTabs };
const sum = (rows) => inr(rows.reduce((n, r) => n + r.amount, 0));
const tab = (active) =>
  'rounded-lg px-3 py-2 text-xs font-bold ' +
  (active ? 'bg-brand-green text-white' : 'text-brand-green-dark hover:bg-emerald-50');
const other = ['crowdfunding', 'coordinatorDonations', 'autoPay'];

export default function PaymentsHub({
  nav,
  go,
  members,
  districts,
  profile,
  review,
  notice,
  onCount,
  allowFees,
  allowDonations,
  manageFees,
  revision,
  dismiss,
  children
}) {
  const [data, setData] = useState(null);
  const [version, setVersion] = useState(0);
  const [filters, setFilters] = useState({});
  const [desk, setDesk] = useState(false);
  const [donation, setDonation] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const refresh = () => setVersion((v) => v + 1);
  const available = Object.keys(types).filter((k) => (k === 'membership' ? allowFees : allowDonations));
  const isOther = nav === 'collections' || nav in collectionTabs;
  const receiptsOnly = nav === 'donationReceipts';
  const sources = available.filter((k) => {
    if (nav === 'payments') return true;
    if (nav === 'programmes') return k === 'membership';
    if (receiptsOnly) return !['autoPay', 'coordinatorDonations'].includes(k);
    return nav in types ? nav === k : other.includes(k);
  });
  const tabs = Object.entries(paymentTabs).filter(
    ([k]) => ['payments', 'donationReceipts'].includes(k) || (k === 'membership' ? allowFees : allowDonations)
  );
  useEffect(() => {
    let current = true;
    setError('');
    setData(null);
    const fees = allowFees && manageFees && api('/api/membership-receipts?ledger=1', { token: getToken() });
    Promise.all([
      fees,
      allowDonations && getDonationsList(),
      allowDonations && getCoordinatorDonations(),
      allowDonations && getRecurringPledges()
    ]).then(([fee, gifts, field, recurring]) => {
      if (!current) return;
      const failed = [fee, gifts, field, recurring].flatMap((res, i) =>
        res && !res.ok ? [['membership receipts', 'donations', 'coordinator collections', 'pledges'][i]] : []
      );
      if (failed.length) setError('Incomplete data. Unable to load ' + failed.join(', ') + '.');
      if (gifts?.ok) onCount(gifts.donations.filter((d) => d.status === 'pending_verification').length);
      setData({
        receipts: fee?.data?.receipts || [],
        donations: gifts?.donations || [],
        coordinators: field?.coordinators || [],
        pledges: recurring?.pledges || []
      });
    });
    return () => {
      current = false;
    };
  }, [version, allowFees, allowDonations, onCount, revision, manageFees]);

  const all = useMemo(
    () =>
      data
        ? ledger({ ...data, members, paymentState, districtOf: (record) => profileDistrict(record)?.name })
        : [],
    [members, data]
  );
  const showLedger = sources.length > 0 && !['beneficiaries', 'otherDonations'].includes(nav);
  const rows = all.filter(
    (r) =>
      sources.includes(r.type) &&
      (nav !== 'programmes' || (r.status === 'paid' && r.member && !r.member.blocked)) &&
      (!receiptsOnly || (r.receipt && r.status === 'paid'))
  );
  const active = filters[nav] || {};
  const shown = filterRows(rows, active);
  const paid = rows.filter((r) => ['paid', 'held'].includes(r.status));
  const tax = rows.filter((r) => r.tax).length;
  const month = day(new Date()).slice(0, 7);
  const stats = receiptsOnly
    ? [
        { label: 'Receipts issued', value: rows.length },
        { label: 'Tax Details Provided', value: tax },
        { label: 'Standard receipts', value: rows.length - tax },
        { label: 'Receipted total', value: sum(paid) }
      ]
    : [
        {
          label: 'Total collected',
          value: sum(paid),
          note: paid.some((r) => r.status === 'held') ? 'Includes funds with coordinators' : ''
        },
        { label: 'This month', value: sum(paid.filter((r) => r.date.startsWith(month))) },
        { label: 'Pending proof verification', value: rows.filter((r) => r.status === 'pending').length },
        { label: 'Receipts issued', value: rows.filter((r) => r.receipt).length }
      ];
  function done(text) {
    dismiss();
    setDesk(false);
    setDonation(null);
    setMessage(text);
    refresh();
  }
  return (
    <section className="space-y-4 min-w-0">
      <div className="bg-white border rounded-2xl p-4 space-y-3">
        <div className="flex justify-between gap-2 items-center flex-wrap">
          <h2 className="text-xl font-extrabold text-brand-green-dark">Payments</h2>
          <div className="flex gap-2">
            <button className={btn.small} onClick={refresh}>
              Refresh
            </button>
            {allowDonations && !receiptsOnly && nav !== 'membership' && (
              <button className={btn.primary} onClick={() => setDesk(true)}>
                Record donation
              </button>
            )}
          </div>
        </div>
        <nav aria-label="Payment views" className="flex flex-wrap gap-1">
          {tabs.map(([key, label]) => (
            <button
              key={key}
              className={tab(nav === key || (key === 'collections' && isOther))}
              onClick={() => go(key)}
            >
              {label}
            </button>
          ))}
        </nav>
        {isOther && (
          <div className="border-t pt-2 flex flex-wrap gap-1">
            {Object.entries(collectionTabs).map(
              ([k, label]) =>
                (k === 'programmes' ? allowFees : allowDonations) && (
                  <button key={k} className={tab(nav === k)} onClick={() => go(k)}>
                    {label}
                  </button>
                )
            )}
          </div>
        )}
      </div>
      {allowFees && !manageFees && sources.includes('membership') && (
        <p className="text-xs">
          Membership tracking is limited to the current status of members in your scope. Historical fee receipts
          require full admin access.
        </p>
      )}
      {error && (
        <p role="alert" className="bg-amber-50 p-3 rounded-xl text-sm">
          {error}
        </p>
      )}
      {(notice || message) && (
        <p role="status" className="bg-white p-3 rounded-lg text-sm">
          {notice || message}
          <button
            aria-label="Dismiss notice"
            className="float-right"
            onClick={() => {
              dismiss();
              setMessage('');
            }}
          >
            ×
          </button>
        </p>
      )}
      {!data ? (
        <p>Loading payments…</p>
      ) : (
        showLedger && (
          <>
            {nav in collectionTabs && (
              <a
                className="inline-block font-bold text-sm text-brand-green underline"
                href="#collection-management"
              >
                Manage {collectionTabs[nav]} ↓
              </a>
            )}
            <StatGrid items={stats} />
            <div className="rounded-2xl bg-white border min-w-0">
              <PaymentFilterBar
                rows={rows}
                shown={shown}
                filters={active}
                setFilters={(f) => setFilters({ ...filters, [nav]: f })}
                sources={sources}
                title={paymentNav[nav]}
                districts={districts}
              />
              <div className="overflow-x-auto rounded-b-2xl">
                <table className="w-full text-left text-xs whitespace-nowrap">
                  <thead className="bg-emerald-50 text-brand-green-dark">
                    <tr>
                      {[
                        'Member / Donor',
                        'Payment type',
                        'Date (IST)',
                        'Amount',
                        'Status',
                        'UTR / Receipt',
                        'Actions'
                      ].map((h) => (
                        <th key={h} className="p-3">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((r) => (
                      <tr key={r.type + ':' + r.id} className="border-t hover:bg-neutral-50 [&>td]:p-3">
                        <td>
                          {r.member ? (
                            <button
                              className="font-bold underline text-brand-green hover:text-brand-green-dark"
                              onClick={() => profile(r.member)}
                            >
                              {r.name} · Member
                            </button>
                          ) : (
                            <>
                              {r.name}
                              <small className="block text-neutral-500">Guest / Unregistered</small>
                            </>
                          )}
                          <div className="text-neutral-500 mt-1">
                            {[r.phone, r.district].filter(Boolean).join(' · ')}
                          </div>
                        </td>
                        <td>
                          {types[r.type]}
                          <div className="text-neutral-500 max-w-48 truncate">{r.purpose}</div>
                        </td>
                        <td>{r.date || '—'}</td>
                        <td className="font-bold">{inr(r.amount)}</td>
                        <td>
                          <Badge
                            tone={
                              { paid: 'green', pending: 'amber', rejected: 'rose', held: 'amber' }[r.status] ||
                              'grey'
                            }
                          >
                            {statuses[r.status]}
                          </Badge>
                          {r.action && r.type !== 'membership' && r.status !== 'rejected' &&
                            <small className="block mt-1 text-neutral-600">
                              {r.receipt ? 'Receipt' : 'Acknowledgment'} · {deliveryLabel(r.action, r.receipt ? 'approval' : 'ack')}
                            </small>}
                          {r.tax && <small className="block mt-1">Tax details provided</small>}
                        </td>
                        <td>
                          {r.ref || '—'}
                          {r.receipt &&
                            (r.type !== 'membership' || manageFees ? (
                              <ReceiptButton className="block mt-1 text-brand-green underline" number={r.receipt}>
                                {r.receipt}
                              </ReceiptButton>
                            ) : (
                              <div>{r.receipt}</div>
                            ))}
                        </td>
                        <td className="space-x-1">
                          {r.action && (r.type !== 'membership' || manageFees) && (
                            <button
                              className={btn.small}
                              onClick={() => (r.type === 'membership' ? review(r.action) : setDonation(r.action))}
                            >
                              Review
                            </button>
                          )}
                          {r.receipt && (r.type !== 'membership' || manageFees) && (
                            <ReceiptButton className={btn.small} number={r.receipt}>
                              View receipt
                            </ReceiptButton>
                          )}
                          {r.member?.status === 'approved' && (
                            <ReceiptButton className={btn.small} cardId={r.member.id}>
                              View ID
                            </ReceiptButton>
                          )}
                          {!r.action && !r.receipt && (
                            <button
                              className={btn.small}
                              onClick={() => {
                                go(r.type);
                                requestAnimationFrame(() =>
                                  document.getElementById('collection-management')?.scrollIntoView()
                                );
                              }}
                            >
                              Manage
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!shown.length && <p className="p-8 text-center text-sm">No matching records.</p>}
              </div>
            </div>
          </>
        )
      )}
      {nav in collectionTabs ? <section id="collection-management">{children(refresh)}</section> : null}
      {donation && (
        <ReviewModal donation={donation} onClose={() => setDonation(null)} onDone={(_, text) => done(text)} />
      )}
      {desk && <DeskModal onClose={() => setDesk(false)} onSaved={done} />}
    </section>
  );
}
