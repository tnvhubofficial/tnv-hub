import { useRef } from 'react';
import { Link } from 'react-router-dom';

const enquiry = '/dashboard?tab=support&enquiry=';
const card = 'rounded-2xl border border-emerald-900/10 bg-white p-6 shadow-sm sm:p-8';
const title = 'my-3 font-display text-xl font-bold text-brand-green-dark sm:text-2xl';

export function VerificationGate({ document }) {
  return <section className={card}>
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-14 w-14 rounded-2xl bg-amber-100 p-3 text-amber-900">
      <rect x="4" y="10" width="16" height="11" rx="2"/><path d="M7 10V7a5 5 0 0 1 10 0v3m-5 4v3"/>
    </svg>
    <h2 className={title}>Verification Required to Unlock Your {document}</h2>
    <p className="max-w-2xl leading-7 text-neutral-700">Your volunteer profile is currently awaiting verification. Our TNV verification team will call you shortly to confirm your details, complete verification, and activate your official ID Card, Certificates, and Appointment Letter.</p>
    <p className="mb-4 mt-6 max-w-xl text-sm leading-6 text-neutral-600">Haven’t received a verification call yet or need urgent assistance? Raise an enquiry and our team will prioritize your request.</p>
    <Link className="btn-register" to={enquiry + 'verification'}>Raise an Enquiry</Link>
  </section>;
}

export function PaymentReview({ memberId }) {
  return <section className={card} role="status">
    <span className="inline-block rounded-full bg-teal-50 px-3 py-1 text-xs font-bold text-teal-800">VERIFICATION IN PROGRESS</span>
    <h2 className={title}>Payment Proof Submitted — Verification Under Review</h2>
    <p className="max-w-2xl text-sm leading-6 text-neutral-700">Thank you for submitting your payment details. Our TNV administrative team will reach out and connect with you shortly to complete your verification and generate your official Receipt, ID Card, and Annual Membership activation.</p>
    <ul className="my-5 flex flex-wrap gap-2 text-xs font-semibold leading-5 text-emerald-900">
      <li className="rounded-xl bg-emerald-50 px-3 py-2">Fee Status: SUBMITTED (UNDER REVIEW)</li>
      <li className="rounded-xl bg-emerald-50 px-3 py-2">Next Step: Team Verification Call &amp; Reconciliation</li>
      <li className="rounded-xl bg-emerald-50 px-3 py-2">Volunteer ID: {memberId}</li>
    </ul>
    <Link className="btn-outline text-center text-sm" to={enquiry + 'payment'}>Need Help? Raise an Enquiry</Link>
  </section>;
}

export function PendingRow({ profile, date, amount }) {
  const dialog = useRef(null);
  const image = profile.payment_screenshot;
  return <tr className="max-sm:grid max-sm:gap-2">
    <td className="hidden sm:table-cell sm:py-4">Awaiting receipt</td>
    <td>Annual Volunteer Membership</td>
    <td>₹{amount}</td>
    <td>{date || 'Submitted'}</td>
    <td className="font-semibold text-teal-800">Pending Verification</td>
    <td className="sm:text-right">
      <button type="button" className="my-1 rounded-lg px-1 py-2 font-bold text-brand-green underline" onClick={() => dialog.current.showModal()}>View Proof</button>
      <dialog ref={dialog} className="w-[min(92vw,32rem)] whitespace-normal rounded-2xl p-6 text-left text-sm backdrop:bg-black/60" aria-label="Payment proof">
        <h3 className={title}>Payment proof</h3>
        <p>₹{amount} · Pending Verification {date && '· ' + date}</p>
        {(profile.gateway_ref || profile.utr) && <p className="my-3 break-all">Reference: {profile.gateway_ref || profile.utr}</p>}
        {/^data:image\/(png|jpe?g|webp);base64,/i.test(image) && <img className="max-h-[60vh] object-contain" src={image} alt="Submitted payment screenshot"/>}
        <button type="button" className="btn-outline mt-4" onClick={() => dialog.current.close()}>Close</button>
      </dialog>
    </td>
  </tr>;
}
