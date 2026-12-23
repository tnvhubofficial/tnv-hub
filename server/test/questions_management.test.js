const assert = require('node:assert/strict');
const { SEEDED_QUESTIONS } = require('../data/questions_seed');
const bands = require('../data/designations.json');
assert.equal(SEEDED_QUESTIONS.length,16);
SEEDED_QUESTIONS.forEach((q,i)=>{
  assert.equal(q.position,i+1);
  assert.equal(q.id,i+1);
  assert.ok(q.active && q.question_en && /[஀-௿]/.test(q.question_ta));
  assert.ok(q.hint.includes('\n') && !q.hint.includes('\\n'));
});
assert.deepEqual(bands.map(b=>b.min),[15,13,11,9,7,5,0]);
assert.equal(new Set(bands.map(b=>b.label)).size,7);
