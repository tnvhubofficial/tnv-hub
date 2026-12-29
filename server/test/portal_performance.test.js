const assert = require('node:assert/strict');

Object.assign(process.env, {
  SUPABASE_URL: 'https://example.invalid', SUPABASE_ANON_KEY: 'test',
  SUPABASE_SERVICE_ROLE_KEY: 'test', AADHAAR_ENCRYPTION_KEY: 'test'
});
const bridge = require('../supabase_bridge');
const ids = Array.from({ length: 20 }, (_, i) => '00000000-0000-4000-8000-' + String(i).padStart(12, '0'));
const queries = [];
global.fetch = async url => {
  const { pathname, searchParams } = new URL(url);
  queries.push({ pathname, select: searchParams.get('select') });
  const rows = ids.map(id => ({ id }));
  if (pathname.endsWith('/audit_log')) return Response.json([{ id: 'snapshot', detail: { items: [
    { profile_id: ids[0], screenshot: 'latest' }, { profile_id: ids[0], screenshot: 'older' }
  ] } }]);
  if (pathname.endsWith('/interview_summary')) return Response.json([]);
  if (pathname.endsWith('/profiles') && searchParams.get('select')?.includes('previous_membership_expiry')) {
    return Response.json([
      {id:ids[0], registered_on_previous_site:true, previous_membership_expiry:'2026-09-20', payment_confirmed_at:'2026-12-28'},
      {id:ids[1], registered_on_previous_site:false, payment_confirmed_at:'2026-06-01'},
      {id:ids[2], registered_on_previous_site:true, previous_membership_expiry:'2026-01-01'}
    ]);
  }
  if (pathname.endsWith('/admin_queue')) {
    rows[0].membership_paid = rows[1].membership_paid = true;
    rows[2].membership_paid_at='2026-11-15';
  }
  return Response.json(rows);
};

(async () => {
  assert.equal((await bridge.getVerificationTargets(ids)).length, 20);
  assert.equal(queries.length, 1);
  assert.deepEqual(await bridge.getVerificationTargets(['invalid']), []);
  assert.equal(queries.length, 1);
  queries.length = 0;
  const queue = await bridge.getAdminQueue('test', { compact: true });
  assert.equal(queue[0].has_payment_screenshot, true);
  assert.equal(queue[0].payment_screenshot, undefined);
  assert.equal(queue[0].previous_membership_expiry,'2026-09-20');
  assert.equal(queue[0].membership_paid_at,undefined);
  assert.equal(queue[1].membership_paid_at,'2026-06-01');
  assert.equal(queue[2].membership_paid_at,'2026-11-15');
  assert(!queries[0].select.includes('photo_path') && queries[0].select !== '*');
  queries.length = 0;
  await bridge.getAdminQueue('test', { photos: ids.join(',') });
  assert.equal(queries.length, 1);
  assert(queries[0].select.includes('photo_path'));
  const proof = await bridge.getAdminQueue('test', { proof: ids[0] });
  assert.equal(proof[0].payment_screenshot, 'latest');
})().catch(err => { console.error(err); process.exitCode = 1; });
