export const types = {
  membership: '₹365 Membership',
  memberDonations: 'Member Donations',
  visitorDonations: 'Visitor Donations',
  crowdfunding: 'Crowdfunding',
  coordinatorDonations: 'Coordinator Collections',
  autoPay: 'Recurring Pledges'
};
export const statuses = {
  paid: 'Paid / Verified',
  pending: 'Proof Sent',
  rejected: 'Rejected',
  unpaid: 'Not Paid',
  held: 'With coordinator'
};
const dateFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});
export function day(value) {
  return value && Number.isFinite(Date.parse(value)) ? dateFormat.format(new Date(value)) : '';
}
export function preset(key, today = day(new Date())) {
  const year = Number(today.slice(0, 4)) - (today.slice(5, 7) < '04' ? 1 : 0);
  const from = { today, month: today.slice(0, 7) + '-01', fy: year + '-04-01' }[key];
  return { from: from || '', to: from ? today : '' };
}
const phone = (value) => {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : '';
};
const lower = (value) =>
  String(value || '')
    .trim()
    .toLowerCase();

export function resolveMember(members) {
  const ids = new Map(),
    contacts = new Map();
  for (const member of members) {
    for (const key of [member.id, member.tnv_id, member.member_id]) if (key) ids.set(key, member);
    for (const key of [phone(member.phone), lower(member.email)]) {
      if (key) contacts.set(key, contacts.has(key) ? null : member);
    }
  }
  return (d) => {
    if (d.is_anonymous) return null;
    const id = d.profile_id || d.volunteer_id || d.memberId || d.member_id || d.user_id;
    if (id && ids.has(id)) return ids.get(id);
    const a = contacts.get(phone(d.donor_phone || d.phone));
    const b = contacts.get(lower(d.donor_email || d.email));
    return a && b && a !== b ? null : a || b;
  };
}

export function ledger({
  members,
  receipts,
  donations,
  coordinators,
  pledges,
  paymentState,
  districtOf = () => null
}) {
  const find = resolveMember(members);
  const rows = [];
  function add(d, type, status, date, member, action) {
    const pan = String(d.pan_number || d.pan || d.details?.pan_number || d.details?.pan || '').trim();
    const tax = Boolean(
      pan || [d.taxDeductionRequested, d.details?.taxDeductionRequested].some((v) => v === true || v === 'true')
    );
    rows.push({
      type,
      status,
      date: day(date),
      member,
      action,
      tax,
      pan,
      name: d.donor_name || member?.full_name || 'Anonymous supporter',
      email: d.donor_email || member?.email,
      phone: d.donor_phone || member?.phone,
      district:
        districtOf(d) ||
        d.district_name ||
        d.district ||
        d.donor_district ||
        (member && districtOf(member)) ||
        member?.district_name ||
        member?.district ||
        member?.home_district ||
        '',
      amount: Number(d.amount || 0),
      ref: d.utr || d.reference || d.gateway_ref,
      receipt: d.receipt_no,
      address: d.address,
      bank: d.bank_name,
      branch: d.branch_name,
      purpose: d.campaign_title || d.tier_label || member?.programme,
      id: d.id || d.receipt_no || member?.id
    });
  }
  // Historical renewals are distinct receipts. Only the current proof is actionable.
  const issued = new Set(),
    paidMembers = new Set();
  for (const d of receipts) {
    if (!d.receipt_no || issued.has(d.receipt_no)) continue;
    issued.add(d.receipt_no);
    const m = find(d);
    const latest = m && (m.receipt_no ? m.receipt_no === d.receipt_no : !paidMembers.has(m.id));
    if (m) paidMembers.add(m.id);
    const action =
      latest && paymentState(m) === 'paid' ? { ...m, receipt_no: d.receipt_no, gateway_ref: d.utr } : null;
    add(d, 'membership', 'paid', d.verified_at, m, action);
  }
  for (const m of members) {
    const status = paymentState(m);
    if (status === 'paid' && (issued.has(m.receipt_no) || (!m.receipt_no && paidMembers.has(m.id)))) continue;
    const paid = status === 'paid';
    add(
      { ...m, amount: 365, receipt_no: paid ? m.receipt_no : null },
      'membership',
      status,
      paid ? m.membership_paid_at : m.payment_submitted_at || m.created_at,
      m,
      m
    );
  }
  for (const d of donations) {
    const m = find(d);
    const status =
      d.status === 'verified' ? 'paid' : ['flagged', 'rejected'].includes(d.status) ? 'rejected' : 'pending';
    add(
      d,
      d.campaign_id ? 'crowdfunding' : m ? 'memberDonations' : 'visitorDonations',
      status,
      d.verified_at || d.created_at,
      m,
      d
    );
  }
  for (const c of coordinators) {
    const settlements = new Map((c.settlements || []).map((s) => [s.id, s.reference]));
    for (const e of c.entries || [])
      add(
        {
          ...e,
          donor_name: c.coordinator_name,
          donor_phone: c.phone,
          district: c.district,
          reference: settlements.get(e.settlement_id)
        },
        'coordinatorDonations',
        e.status === 'SETTLED' ? 'paid' : 'held',
        e.collected_on,
        find(c)
      );
  }
  for (const p of pledges) {
    for (const entry of p.payments || []) add({ ...p, ...entry }, 'autoPay', 'paid', entry.received_on, find(p));
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}

export function filterRows(rows, f) {
  const q = lower(f.query);
  const digits = /^[+()0-9 -]+$/.test(q) ? q.replace(/\D/g, '') : '';
  return rows.filter(
    (r) =>
      (!f.type || r.type === f.type) &&
      (!f.status || f.status === r.status) &&
      (!f.tax || (f.tax === 'tax') === r.tax) &&
      (!f.district || lower(r.district) === lower(f.district)) &&
      (!f.from || r.date >= f.from) &&
      (!f.to || (r.date && r.date <= f.to)) &&
      (!q ||
        (digits && phone(r.phone).includes(digits.slice(-10))) ||
        [
          r.name,
          r.phone,
          r.district,
          r.email,
          r.pan,
          r.receipt,
          r.ref,
          r.id,
          r.purpose,
          r.member?.full_name,
          r.member?.phone,
          r.member?.email,
          r.member?.tnv_id
        ].some((v) => lower(v).includes(q)))
  );
}

export const columns = [
  'Date (IST)',
  'Type',
  'Name',
  'Phone',
  'Email',
  'District',
  'Amount (INR)',
  'Status',
  'Receipt No',
  'UTR',
  'PAN',
  'Tax details',
  'Address',
  'Bank',
  'Branch',
  'Purpose'
];
export function exportRows(rows) {
  return rows.map((r) =>
    [
      r.date,
      types[r.type],
      r.name,
      r.phone,
      r.email,
      r.district,
      r.amount,
      statuses[r.status],
      r.receipt,
      r.ref,
      r.pan,
      r.tax ? 'Provided' : 'Standard',
      r.address,
      r.bank,
      r.branch,
      r.purpose
    ].map((v) => (typeof v === 'string' && /^\s*[=+@-]/.test(v) ? "'" + v : (v ?? '')))
  );
}
