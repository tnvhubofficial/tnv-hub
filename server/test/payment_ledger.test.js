const assert = require('node:assert/strict');

async function test() {
  const { day, preset, ledger, filterRows, exportRows, resolveMember } = await import(
    '../../client/src/components/admin/paymentLedger.mjs'
  );
  const members = [
    {
      id: 'm1',
      full_name: 'Meena',
      district_name: 'Chennai',
      email: 'meena@example.org',
      phone: '9840001111',
      receipt_no: 'M/RCP-0002'
    },
    { id: 'm2', full_name: 'Bala', district_name: 'Salem', phone: '9840011111' }
  ];
  const match = resolveMember(members);
  assert.equal(match({ donor_phone: '+91 98400 01111' }), members[0]);
  assert.equal(match({ donor_email: ' MEENA@EXAMPLE.ORG ' }), members[0]);
  assert.equal(match({ memberId: 'm1' }), members[0]);
  assert.equal(match({ donor_email: members[0].email, donor_phone: members[1].phone }), null);
  assert.equal(match({ is_anonymous: true, volunteer_id: 'm1' }), null);
  const rows = ledger({
    members,
    paymentState: (m) => (m.id === 'm1' ? 'paid' : 'unpaid'),
    receipts: ['0002', '0001'].map((no, i) => ({
      profile_id: 'm1',
      receipt_no: 'M/RCP-' + no,
      amount: 365,
      verified_at: 2026 - i + '-04-02'
    })),
    donations: [
      {
        id: 'one',
        status: 'verified',
        amount: 100,
        pan_number: 'ABCDE1234F',
        taxDeductionRequested: false,
        verified_at: '2026-03-31T18:30:00Z',
        donor_phone: members[0].phone,
        receipt_no: 'TNV-DON-2026-0002',
        utr: 'UTR555'
      },
      {
        id: 'two',
        status: 'verified',
        amount: 50,
        campaign_id: 'camp',
        volunteer_id: 'm1',
        taxDeductionRequested: true
      },
      { id: 'three', status: 'pending_verification', amount: 250, donor_name: '=test', district: 'Salem' }
    ],
    coordinators: [
      {
        coordinator_name: 'Desk',
        entries: [{ id: 'e', amount: 150, status: 'SETTLED', settlement_id: 's' }],
        settlements: [{ id: 's', reference: 'BANK' }]
      }
    ],
    pledges: [{ donor_name: 'Pledge', amount: 5000, payments: [{ id: 'p', amount: 25, reference: 'REC' }] }]
  });
  assert.equal(rows.length, 8);
  assert.equal(
    rows.filter((r) => r.status === 'paid').reduce((sum, r) => sum + r.amount, 0),
    1055
  );
  assert.equal(rows.filter((r) => r.tax).length, 2);
  assert.equal(rows.filter((r) => r.type === 'membership' && r.action && r.receipt).length, 1);
  assert.equal(day('2026-03-31T18:29:59Z'), '2026-03-31');
  assert.deepEqual(preset('fy', '2026-03-31'), { from: '2025-04-01', to: '2026-03-31' });
  assert.deepEqual(preset('fy', '2026-04-01'), { from: '2026-04-01', to: '2026-04-01' });
  const filters = {
    district: 'Chennai',
    from: '2026-04-01',
    to: '2026-04-01',
    type: 'memberDonations',
    status: 'paid',
    tax: 'tax'
  };
  for (const query of [
    'meena',
    '98400 01111',
    'chennai',
    'MEENA@EXAMPLE.ORG',
    'abcde1234f',
    'don-2026',
    'utr555'
  ]) {
    const result = exportRows(filterRows(rows, { ...filters, query }));
    assert.equal(result.length, 1);
    assert.equal(result[0][8], 'TNV-DON-2026-0002');
  }
  for (const change of [{ district: 'Salem' }, { status: 'pending' }, { tax: 'standard' }, { to: '2026-03-31' }]) {
    assert.equal(filterRows(rows, { ...filters, ...change }).length, 0);
  }
  assert.equal(exportRows(filterRows(rows, { query: '=test' }))[0][2], "'=test");
}
test().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
