// The Hub uses the anniversary of a verified payment in India, including a
// February 28 anniversary for leap-day payments. Imported terms keep their dates.
const calendar = new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'});
export function day(value) {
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
  // The server supplies a verified date. The verification queue's separate
  // payment_confirmed_at can default to the registration date for SLA reporting.
  const hubDate=day(p.membership_paid_at || p.paid_at);
  const verified=!!p.membership_paid || p.payment_status==='paid';
  const hub=!!(hubDate || (verified && (!previous || p.receipt_no)));
  const end=hubDate && hub ? anniversary(hubDate) : oldEnd || anniversary(oldPayment);
  const today=day(now);
  const days=end ? Math.round((Date.parse(end)-Date.parse(today))/86400000) : null;
  const registered=day(p.created_at);
  const registeredDays=registered && registered<=today ? Math.round((Date.parse(today)-Date.parse(registered))/86400000) : null;
  const pending=p.payment_status==='pending_verification';
  const paid=hub || previous;
  const expired=days!==null && days<=0;
  const reminder=pending && paid ? 'Renewal awaiting verification' :
    !paid || days===null ? '' : expired ? 'Membership renewal overdue' :
    days<=7 ? 'Membership expires soon' : days<=30 ? 'Membership renewal approaching' : '';
  const status=days===0 && !pending ? 'Membership expires today' : reminder || (pending ? 'Payment awaiting verification' :
    paid ? (end ? 'Membership active' : 'Paid · validity not recorded') :
    p.payment_status==='rejected' ? 'Payment rejected' : 'No verified payment');
  return {previous,oldPayment,oldEnd,hub,hubDate,paid,pending,end,days,expired,reminder,status,
    registered,registeredDays,submitted:day(p.payment_submitted_at),renewing:pending && paid};
}

export const dayCount = n => n === 1 ? '1 day' : n + ' days';
export function termLabel(m) {
  if (m.days === null) return m.paid ? 'Validity date missing' : 'No verified membership';
  if (!m.days) return 'Renewal due today';
  return m.expired ? dayCount(-m.days) + ' overdue' : dayCount(m.days) + ' left';
}

export function profileMembershipRows(m) {
  const registered = [displayDate(m.registered),
    m.registeredDays != null && dayCount(m.registeredDays) + ' with TNV'];
  const validity = [
    m.end && (m.expired ? 'Expired on ' : 'Valid until ') + displayDate(m.end),
    !m.paid && m.pending ? 'Payment under review' : termLabel(m)
  ];
  return [
    ['Registered on', registered.filter(Boolean).join(' · ')],
    ['Membership validity', validity.filter(Boolean).join(' · ')]
  ];
}

export function trackingGroups(m) {
  if (!m.paid) return [];
  const keys=['all'];
  if (m.renewing) keys.push('pending');
  if (m.days === null) return [...keys, 'undated'];
  if (m.expired) return [...keys, 'expired'];
  keys.push('active');
  if (m.days <= 30) keys.push('month');
  if (m.days <= 7) keys.push('week');
  return keys;
}
