// The Hub uses the anniversary of a verified payment in India, including a
// February 28 anniversary for leap-day payments. Imported terms keep their dates.
const calendar = new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'});
function day(value) {
  const date = value && new Date(value);
  return date && Number.isFinite(date.getTime()) ? calendar.format(date) : '';
}
export function anniversary(value) {
  const date=day(value);
  if (!date) return '';
  const year=Number(date.slice(0,4))+1;
  return year+(date.endsWith('-02-29') ? '-02-28' : date.slice(4));
}
export const displayDate = value => value ? value.split('-').reverse().join('/') : '';
export function membershipSummary(p, now = new Date()) {
  const oldPayment=day(p.previous_payment_verified_on);
  const oldEnd=day(p.previous_membership_expiry);
  const previous=!!(oldPayment || oldEnd);
  const hubDate=day(p.membership_paid_at || p.paid_at);
  const verified=!!p.membership_paid || p.payment_status==='paid';
  const hub=!!(hubDate || (verified && (!previous || p.receipt_no)));
  const end=hubDate && hub ? anniversary(hubDate) : oldEnd || anniversary(oldPayment);
  const days=end ? Math.round((Date.parse(end)-Date.parse(day(now)))/86400000) : null;
  const pending=p.payment_status==='pending_verification';
  const paid=hub || previous;
  const expired=days!==null && days<=0;
  const reminder=pending && paid ? 'Renewal awaiting verification' :
    !paid || days===null ? '' : expired ? 'Membership renewal overdue' :
    days<=7 ? 'Membership expires soon' : days<=30 ? 'Membership renewal approaching' : '';
  const status=reminder || (pending ? 'Payment awaiting verification' :
    paid ? (end ? 'Membership active' : 'Paid · validity not recorded') :
    p.payment_status==='rejected' ? 'Payment rejected' : 'No verified payment');
  return {previous,oldPayment,oldEnd,hub,hubDate,paid,pending,end,days,expired,reminder,status};
}
