const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const bridge = require('../supabase_bridge');

async function run() {
  assert.equal(bridge.isConfigured(), false, 'Run through the isolated test runner');
  const key = 'test_lock_' + process.pid;
  const file = path.join(os.tmpdir(), 'tnv_' + key + '.json');
  const rename = fs.renameSync;
  let locked = true;
  fs.renameSync = (from, to) => {
    if (to === file && locked) {
      locked = false;
      throw Object.assign(new Error('Busy'), {code: 'EBUSY'});
    }
    return rename(from, to);
  };
  try {
    assert.equal(await bridge.saveSupabaseSnapshot(key, ['initial']), true);
    locked = true;
    const stale = bridge.saveSupabaseSnapshot(key, ['old']);
    assert.equal(await bridge.saveSupabaseSnapshot(key, ['new']), true);
    assert.equal(await stale, false);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), ['new']);
    assert.equal(fs.readdirSync(os.tmpdir()).some(f => f.startsWith(path.basename(file) + '.')), false);
  } finally {
    fs.renameSync = rename;
    fs.rmSync(file, {force:true});
  }
}
run().catch(err => { console.error(err); process.exitCode = 1; });
