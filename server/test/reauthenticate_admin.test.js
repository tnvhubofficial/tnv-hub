const assert = require('node:assert/strict');
const { confirmSessionPassword } = require('../supabase_bridge');

async function test() {
  let response;
  global.fetch = async (url, opts) => {
    if (url.endsWith('/auth/v1/user')) {
      assert.equal(opts.headers.Authorization, 'Bearer session');
      return Response.json({ id: 'master', email: 'login@example.org' });
    }
    assert.deepEqual(JSON.parse(opts.body), { email: 'login@example.org', password: ' exact password ' });
    return response;
  };
  const check = () => confirmSessionPassword('session', 'master', ' exact password ');
  response = Response.json({ user: { id: 'master' }, access_token: 'confirmed' });
  assert.equal(await check(), true);
  response = Response.json({ user: { id: 'other' }, access_token: 'other' });
  assert.equal(await check(), false);
  response = Response.json({ error_code: 'invalid_credentials' }, { status: 400 });
  assert.equal(await check(), false);
  response = Response.json({}, { status: 500 });
  await assert.rejects(check(), /unavailable/);
}
test().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
