const assert = require('node:assert/strict');
process.env.SUPABASE_URL = 'https://mock.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'offline';
process.env.AADHAAR_ENCRYPTION_KEY = 'offline';
const bridge = require('../supabase_bridge');

async function run() {
  const key = 'sync_events';
  let requests = 0;
  global.fetch = async url => {
    requests++;
    await new Promise(resolve => setTimeout(resolve, 10));
    return Response.json(url.includes('select=detail')
      ? [{ detail: { events: [{ title: 'Drive' }] } }]
      : [{ id: 'saved' }]);
  };
  const results = await Promise.all(Array.from({ length: 50 }, () => bridge.getSupabaseSnapshot(key)));
  assert.equal(requests, 2);
  results[0].events[0].title = 'Unsaved';
  assert.equal(results[1].events[0].title, 'Drive');
  await bridge.getSupabaseSnapshot(key, { bypassCache: true });
  assert.equal(requests, 3);
  // A cold read from audit_log unwraps the items array. Check through the
  // route itself that it can still see an existing vote and its owner.
  const poll = { id: 'sample', event_id: 'drive', title: 'Survey', votes: [{ user_id: 'member', comment: 'Private' }] };
  global.fetch = async url => Response.json(url.includes('select=detail')
    ? [{ detail: { items: [poll] } }] : [{ id: 'poll-version' }]);
  let reply;
  await require('../routes/polls')({
    req: { method: 'GET' }, pathname: '/api/events/drive/polls', storage: bridge,
    getEvent: async id => ({ visible: id === 'drive' }),
    getAuthUser: async () => ({ id: 'member', status: 'approved' }),
    sendJson: (_, status, data) => { reply = { status, ...data }; }
  });
  assert.equal(reply.status, 200);
  assert.equal(reply.polls[0].voted, true);
  assert.equal(reply.polls[0].votes, undefined);

  global.fetch = async () => new Response('', { status: 503 });
  assert.equal(await bridge.saveSupabaseSnapshot(key, results[0]), false);
  assert.equal((await bridge.getSupabaseSnapshot(key)).events[0].title, 'Drive');
  await assert.rejects(bridge.getSupabaseSnapshot(key, { bypassCache: true, strict: true }));
  assert.equal((await bridge.refreshSession('offline')).unavailable, true);
}

run().catch(err => { console.error(err); process.exitCode = 1; });
