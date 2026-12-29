import MemberName from './MemberName.jsx';
import ReceiptButton from '../ReceiptButton.jsx';
import ReceiptFields, { receiptErrors } from '../ReceiptFields.jsx';
import FeedbackForm from '../form/Feedback.jsx';
import { useEffect, useState } from 'react';
import Spinner from '../Spinner.jsx';
import {
  getDonationProof, verifyDonationCredit, resendDonationEmail, createDonation, getAdminCampaigns, errorText
} from '../../lib/donationService.js';
import {
  inr, formatDate, formatDateTime, btn, inputCls, Badge, Notice,
  Field, Modal, SubmitButton
} from './donations/ui.jsx';

// Donation actions shared by all payment views.
// Money given on the public page waits here until an admin sees it in the bank
// statement; only then is a receipt number issued and emailed.

const STATUS = {
  pending_verification: { label: 'Awaiting verification', tone: 'amber' },
  verified: { label: 'Verified', tone: 'green' },
  rejected: { label: 'Rejected', tone: 'rose' },
  flagged: { label: 'Rejected', tone: 'rose' }
};
const statusOf = d => (d.status === 'flagged' ? 'rejected' : d.status || 'pending_verification');
const panOf = d => d.pan_number || d.pan || '';

const CHANNELS = ['Cash', 'Cheque', 'UPI', 'Bank transfer'];
const EMPTY_FORM = { donor_name: '', donor_phone: '', donor_email: '', pan_number: '', amount: '', payment_channel: 'Cash', utr: '', campaign_id: '', confirm_received: true };

function Detail({ label, children, mono }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-neutral-muted">{label}</dt>
      <dd className={`mt-0.5 break-words text-sm text-neutral-900 ${mono ? 'font-mono' : ''}`}>{children || '—'}</dd>
    </div>
  );
}

export function deliveryLabel(d, stage) {
  if (!d.donor_email) return 'No email provided';
  const state = d[stage + 'EmailStatus'];
  return ({ sending: 'Sending', sent: 'Sent', logged: 'Log only', failed: 'Failed',
    queued: 'Queued', skipped: 'Skipped' })[state] || 'No email record';
}

export function ReviewModal({ donation: d, onClose, onDone }) {
  const [proof, setProof] = useState({ loading: Boolean(d.has_proof), src: '', error: '' });
  const [step, setStep] = useState('view'); // view | confirm | reject
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const status = statusOf(d);
  const stage = status === 'verified' ? 'approval' : 'ack';
  const emailStatus = d[stage + 'EmailStatus'];
  const waiting = emailStatus === 'queued' || (emailStatus === 'sending' &&
    Date.now() - Date.parse(d[stage + 'EmailStartedAt']) < 120000);
  async function resend() {
    setBusy(true);
    setError('');
    const res = await resendDonationEmail(d, stage);
    setBusy(false);
    if (!res.ok) { setError(errorText(res)); return; }
    const updated = res.data.donation;
    onDone(updated, 'Email for ' + d.id + ' · ' + deliveryLabel(updated, stage));
  }

  useEffect(() => {
    let live = true;
    if (!d.has_proof) return undefined;
    getDonationProof(d.id).then(r => { if (live) setProof({ loading: false, src: r.ok ? r.screenshot : '', error: r.ok ? '' : r.error }); });
    return () => { live = false; };
  }, [d.id, d.has_proof]);

  const act = async action => {
    setBusy(true);
    setError('');
    const res = await verifyDonationCredit({ donation_id: d.id, revision: d.revision, action, reason: action === 'reject' ? reason.trim() : undefined });
    setBusy(false);
    if (!res.ok) { setError(errorText(res)); return; }
    const updated = res.data.donation || { ...d, status: res.data.status, receipt_no: res.data.receipt_no };
    onDone(updated, action === 'verify'
      ? `Verified. Receipt ${res.data.receipt_no} issued. Email · ${deliveryLabel(updated, 'approval')}.`
      : `Donation from ${d.donor_name || 'the donor'} marked as rejected.`);
  };

  const footer = status !== 'pending_verification' ? (
    <>
      {d.receipt_no && <ReceiptButton className={btn.secondary} number={d.receipt_no}>Download receipt PDF</ReceiptButton>}
      <button type="button" className={btn.primary} onClick={onClose}>Close</button>
    </>
  ) : step === 'confirm' ? (
    <>
      <button type="button" className={btn.secondary} onClick={() => setStep('view')} disabled={busy}>Back</button>
      <button type="button" className={btn.primary} onClick={() => act('verify')} disabled={busy} aria-busy={busy || undefined}>{busy && <Spinner className="h-3.5 w-3.5" />}Yes, verify and issue receipt</button>
    </>
  ) : step === 'reject' ? (
    <>
      <button type="button" className={btn.secondary} onClick={() => setStep('view')} disabled={busy}>Back</button>
      <button type="button" className={btn.dangerSolid} onClick={() => act('reject')} disabled={busy || reason.trim().length < 4} aria-busy={busy || undefined}>{busy && <Spinner className="h-3.5 w-3.5" />}Reject donation</button>
    </>
  ) : (
    <>
      <button type="button" className={btn.danger} onClick={() => setStep('reject')}>Reject</button>
      <button type="button" className={btn.primary} onClick={() => setStep('confirm')}>Verify payment</button>
    </>
  );

  return (
    <Modal title={<>{inr(d.amount)} from <MemberName person={d.is_anonymous ? {} : d} memberId={!d.is_anonymous && d.volunteer_id} lookup guest>{d.donor_name || 'Anonymous supporter'}</MemberName></>} description={`Reference ${d.id}`} onClose={onClose} footer={footer} size="lg">
      <div className="space-y-4">
        {error && <Notice notice={{ tone: 'error', text: error }} />}
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
          <Detail label="Status"><Badge tone={STATUS[status].tone}>{STATUS[status].label}</Badge></Detail>
          <Detail label="Submitted">{formatDateTime(d.created_at)}</Detail>
          {d.updated_at && <Detail label="Updated">{formatDateTime(d.updated_at)}</Detail>}
          <Detail label="Payment mode">{d.payment_channel}</Detail>
          <Detail label="UTR / reference" mono>{d.utr}</Detail>
          <Detail label="Phone">{d.donor_phone}</Detail>
          <Detail label="Email">{d.donor_email}</Detail>
          <Detail label="PAN" mono>{panOf(d)}</Detail>
          <Detail label="Purpose">{d.campaign_title || d.tier_label}</Detail>
          {d.receipt_no && <Detail label="Receipt no" mono>{d.receipt_no}</Detail>}
          {d.verified_by && <Detail label="Verified by">{`${d.verified_by}, ${formatDate(d.verified_at)}`}</Detail>}
          {d.recorded_by && <Detail label="Recorded by">{d.recorded_by}</Detail>}
          {status === 'rejected' && <Detail label="Reason for rejection">{d.rejection_reason || d.flag_reason}</Detail>}
        </dl>

        <div className="rounded-xl border bg-neutral-50 p-3 text-xs space-y-2">
          {['ack', 'approval'].map(key => {
            const sent = d[key + 'EmailSentAt'];
            return <p key={key}>
              <strong>{key === 'ack' ? 'Acknowledgment' : 'Approval & receipt'}</strong> · {deliveryLabel(d, key)}
              {sent && <span className="block text-neutral-600">Last sent {formatDateTime(sent)}</span>}
            </p>;
          })}
          {d.donor_email && status !== 'rejected' && step === 'view' &&
            <button type="button" disabled={busy || waiting} onClick={resend} className={btn.secondary}>
              Resend Email
            </button>}
        </div>
        {d.has_proof && (
          <div>
            <p className="mb-1.5 text-xs text-neutral-muted">Payment screenshot from the donor</p>
            <div className="flex min-h-40 items-center justify-center overflow-hidden rounded-lg border border-neutral-200 bg-neutral-50">
              {proof.loading ? <Spinner className="h-5 w-5 text-neutral-400" /> : proof.src
                ? <a href={proof.src} target="_blank" rel="noopener noreferrer" className="block"><img loading="lazy" decoding="async" src={proof.src} alt={`Payment screenshot for ${inr(d.amount)}`} className="max-h-[420px] w-auto object-contain" /></a>
                : <p className="p-4 text-sm text-neutral-muted">{proof.error || 'The screenshot could not be loaded.'}</p>}
            </div>
          </div>
        )}

        {status === 'pending_verification' && step === 'view' && (
          <p className="rounded-lg bg-neutral-50 px-3 py-2.5 text-[0.8125rem] leading-relaxed text-neutral-700">
            Find a credit of <strong>{inr(d.amount)}</strong>{d.utr ? <> with reference <span className="font-mono">{d.utr}</span></> : ''} in the trust’s bank statement before verifying. A screenshot alone is not proof that the money arrived.
          </p>
        )}
        {step === 'confirm' && (
          <Notice notice={{ tone: 'warn', text: `This issues the next receipt number${d.donor_email ? ` and emails it to ${d.donor_email}` : ''}. A receipt cannot be withdrawn here once issued.` }} />
        )}
        {step === 'reject' && (
          <Field label="Reason for rejecting" hint="Kept with the record, for example: no matching credit in the bank statement.">
            {id => <textarea id={id} rows={3} value={reason} onChange={e => setReason(e.target.value)} className={`${inputCls} py-2`} maxLength={300} />}
          </Field>
        )}
      </div>
    </Modal>
  );
}

export function DeskModal({ onClose, onSaved }) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [campaigns, setCampaigns] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState({ text: '', field: '' });
  const set = (k, v) => {
    if (error.field === k) setError({ text: '', field: '' });
    setForm(f => ({ ...f, [k]: v }));
  };
  const cashOrCheque = form.payment_channel === 'Cash' || form.payment_channel === 'Cheque';

  useEffect(() => { getAdminCampaigns().then(r => setCampaigns(r.campaigns.filter(c => c.status === 'ACTIVE'))); }, []);

  const submit = async e => {
    e.preventDefault();
    if (Object.keys(receiptErrors(form)).length) return;
    setBusy(true);
    setError({ text: '', field: '' });
    const res = await createDonation({
      ...form,
      amount: Number(form.amount),
      utr: form.payment_channel === 'Cheque' ? '' : form.utr.trim(),
      tier_label: form.payment_channel === 'Cheque' && form.utr.trim() ? `Cheque no. ${form.utr.trim()}` : undefined,
      campaign_id: form.campaign_id || undefined
    });
    setBusy(false);
    if (!res.ok) { setError({ text: errorText(res), field: res.data?.field || '' }); return res; }
    onSaved(res.data.receipt_no
      ? `Recorded. Receipt ${res.data.receipt_no} issued${form.donor_email ? ` and emailed to ${form.donor_email}` : ''}.`
      : 'Recorded. It is waiting for verification in the list.');
    return res;
  };

  const err = f => (error.field === f ? error.text : '');

  return (
    <Modal
      title="Record a donation"
      description="For money handed in at the office or sent directly to the trust’s account."
      onClose={onClose}
      size="lg"
      footer={(
        <>
          <button type="button" className={btn.secondary} onClick={onClose}>Cancel</button>
          <SubmitButton form="desk-donation" busy={busy}>{form.confirm_received ? 'Record and issue receipt' : 'Record donation'}</SubmitButton>
        </>
      )}
    >
      <FeedbackForm id="desk-donation" onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
        {error.text && !error.field && <div className="sm:col-span-2"><Notice notice={{ tone: 'error', text: error.text }} /></div>}
        <Field label="Donor name" error={err('donor_name')}>{id => <input id={id} className={inputCls} value={form.donor_name} onChange={e => set('donor_name', e.target.value)} autoComplete="off" required />}</Field>
        <Field label="Mobile number" error={err('donor_phone')}>{id => <input id={id} className={inputCls} value={form.donor_phone} onChange={e => set('donor_phone', e.target.value.replace(/\D/g, '').slice(0, 10))} inputMode="numeric" required />}</Field>
        <Field label="Email" hint="The receipt is emailed here." error={err('donor_email')}>{id => <input id={id} type="email" className={inputCls} value={form.donor_email} onChange={e => set('donor_email', e.target.value)} />}</Field>
        <ReceiptFields value={form} onChange={setForm} desk />
        <Field label="Amount (₹)" error={err('amount')}>{id => <input id={id} className={inputCls} value={form.amount} onChange={e => set('amount', e.target.value.replace(/[^\d.]/g, ''))} inputMode="decimal" required />}</Field>
        <Field label="Paid by">
          {id => (
            <select id={id} className={inputCls} value={form.payment_channel} onChange={e => set('payment_channel', e.target.value)}>
              {CHANNELS.map(c => <option key={c}>{c}</option>)}
            </select>
          )}
        </Field>
        {form.payment_channel !== 'Cash' && (
          <Field label={form.payment_channel === 'Cheque' ? 'Cheque number' : 'UTR (12 digits)'} error={err('utr')}>
            {id => <input id={id} className={`${inputCls} font-mono`} value={form.utr} onChange={e => set('utr', e.target.value.replace(/\s/g, ''))} inputMode="numeric" />}
          </Field>
        )}
        <Field label="Campaign" hint="Leave blank for a general donation." error={err('campaign_id')}>
          {id => (
            <select id={id} className={inputCls} value={form.campaign_id} onChange={e => set('campaign_id', e.target.value)}>
              <option value="">General donation</option>
              {campaigns.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          )}
        </Field>
        <label className="flex items-start gap-2.5 rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-sm sm:col-span-2">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-green" checked={form.confirm_received} onChange={e => set('confirm_received', e.target.checked)} />
          <span>
            <span className="font-semibold text-neutral-900">{cashOrCheque ? 'I have the money in hand' : 'I have seen this credit in the bank statement'}</span>
            <span className="block text-xs text-neutral-muted">Issues the {'Payment Acknowledgment Receipt'} now. Untick to leave it for verification later{form.payment_channel === 'Cheque' ? ', for example until the cheque clears' : ''}.</span>
          </span>
        </label>
      </FeedbackForm>
    </Modal>
  );
}
