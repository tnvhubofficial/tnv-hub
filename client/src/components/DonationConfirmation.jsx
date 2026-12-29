import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import ReceiptButton from './ReceiptButton.jsx';

export default function DonationConfirmation({ result, edit, reset }) {
  const card = useRef(null);
  const verified = result.status === 'verified';
  useEffect(() => {
    card.current.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);
  const rows = [
    ['Submitted amount', '₹' + Number(result.amount).toLocaleString('en-IN', {minimumFractionDigits: 2})],
    ['Transaction / UTR ID', result.utr || 'Screenshot submitted'],
    ['Date and time', new Date(result.submitted_at).toLocaleString('en-IN', {
      dateStyle:'medium', timeStyle:'short', timeZone:'Asia/Kolkata'
    }) + ' IST'],
    ['Reference ID', result.reference]
  ];
  return <section ref={card} tabIndex={-1} aria-labelledby="donation-confirmed"
    className="mx-auto max-w-xl rounded-3xl border border-emerald-900/15 bg-white px-5 py-5 text-center shadow-sm outline-none sm:p-10">
    <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-[#134e2a] text-white ring-4 ring-emerald-50">
      <svg aria-hidden="true" className="h-8 w-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7"/>
      </svg>
    </div>
    <h1 id="donation-confirmed" className="mt-4 text-2xl sm:text-3xl font-extrabold text-[#134e2a] font-display">
      Donation Details Submitted Successfully
    </h1>
    <span className={'mt-4 inline-block rounded-full px-3 py-1 text-xs font-bold border ' +
      (verified ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-[#eab308] text-amber-950')}>
      {verified ? 'Verified' : 'Verification Pending'}
    </span>
    <p role="status" className="mt-3 text-sm leading-5 sm:leading-6 text-neutral-700">{verified
      ? 'Thank you for your contribution! Your donation has been verified and your receipt is ready.'
      : 'Thank you for your contribution! We have received your payment details. Our TNV team will verify your payment and generate your official receipt shortly.'}</p>
    <dl className="my-4 divide-y rounded-xl bg-neutral-50 px-4 border text-sm">
      {rows.map(([label,value]) => <div key={label} className="flex flex-wrap justify-between gap-x-3 gap-y-1 py-2.5 text-left">
        <dt className="text-neutral-600">{label}</dt><dd className="font-semibold break-all text-[#134e2a]">{value}</dd>
      </div>)}
    </dl>
    <p className="mb-4 text-sm text-neutral-600 break-words">
      {result.donor_email ? <>We’ll email your receipt to <strong>{result.donor_email}</strong>.</> : 'Keep your reference ID so our team can help you collect your receipt.'}
    </p>
    {verified && result.pdf_url && <ReceiptButton number={result.receipt_no} pdfUrl={result.pdf_url} className="btn-register">View receipt</ReceiptButton>}
    {!verified && <button type="button" onClick={edit} className="w-full rounded-xl bg-[#134e2a] text-white py-3 font-semibold text-sm">Update payment details</button>}
    <div className="mt-3 flex flex-wrap justify-center gap-x-6 text-sm font-semibold text-brand-green">
      <Link to="/" className="py-3 hover:underline">Back to Home</Link>
      <button type="button" onClick={reset} className="py-3 hover:underline">Make another contribution</button>
    </div>
  </section>;
}
