const assert = require('node:assert/strict');
const migrate = require('../lib/eventScheduleMigration');
const { formatEventTimeRange } = require('../lib/publicDisplay.mjs');

async function run() {
  const event = {
    id: 'evt-1798262880981-615', updated_at: '2026-12-26T12:51:18.540Z',
    start_date: '2026-12-31', end_date: '2026-12-31', start_time: '08:40', end_time: '13:20'
  };
  const other = { ...event, id: 'other' };
  const original = { events: [other, event], registrations: [{ event_id: event.id }, { event_id: event.id }], deletedEvents: [] };
  const versions = new Map([['sync_events', 'latest']]);
  let saves = 0;
  const storage = {
    saveSupabaseSnapshot: async (key, data, expected) => {
      assert.equal(key, 'sync_events');
      assert.equal(expected, versions);
      assert.equal(data.registrations, original.registrations);
      saves++;
      return true;
    }
  };
  const saved = await migrate(original, versions, storage);
  assert.equal(saved.events[0], other);
  assert.equal(saved.events[1].start_date, '2026-12-31');
  assert.equal(saved.events[1].end_date, '2027-01-01');
  assert.equal(formatEventTimeRange(saved.events[1]), '8:40 PM - 1:20 AM');
  assert.equal(await migrate(saved, versions, storage), saved);
  const edited = { ...original, events: [{ ...event, updated_at: 'later' }] };
  assert.equal(await migrate(edited, versions, storage), edited);
  assert.equal(saves, 1);
  const concurrent = { ...original, registrations: [...original.registrations, { event_id: event.id }] };
  assert.equal(await migrate(original, versions, {
    saveSupabaseSnapshot: async () => false, getSupabaseSnapshot: async () => concurrent
  }), concurrent);
}
run().catch(err => { console.error(err); process.exitCode = 1; });
