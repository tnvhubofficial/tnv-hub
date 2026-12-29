const assert = require('node:assert/strict');

async function testInterview() {
  const { interviewSheet } = await import('../../client/src/lib/interviewSheet.mjs');
  const questions = Array.from({ length: 16 }, (_, i) => ({ id: i + 20 }));
  const marks = Object.fromEntries(questions.map(q => [q.id, 1]));
  assert.equal(interviewSheet(questions, {}).complete, false);
  assert.equal(interviewSheet(questions.slice(0, 10), marks).complete, false);
  assert.equal(interviewSheet(questions, marks, true).total, 16.5);

  // A historical mark cannot substitute for an unanswered active question.
  marks[1] = 1;
  delete marks[20];
  const partial = interviewSheet(questions, marks);
  assert.deepEqual(partial.missing, ['Q1']);
  assert.equal(partial.count, 15);
  assert.equal(partial.complete, false);
  assert.equal(partial.scores[1], undefined);
  for (const invalid of [null, '', 0.75, NaN]) {
    marks[20] = invalid;
    assert.equal(interviewSheet(questions, marks).complete, false);
  }
  marks[20] = 0;
  marks[21] = 0.5;
  const full = interviewSheet(questions, marks, true);
  assert.equal(full.complete, true);
  assert.equal(full.scores[20], 0);
  assert.equal(full.total, 15);
  const bands = require('../data/designations.json');
  const { computeResult } = await import('../../client/src/utils/selectionScoring.ts');
  for (const [i, min] of [15, 13, 11, 9, 7, 5].entries()) {
    const scores = [...Array(min - 1).fill(1), 0.5, ...Array(16 - min).fill(0)];
    assert.equal(computeResult(scores, false).roleLabel, bands[i + 1].label);
    assert.equal(computeResult(scores, true).roleLabel, bands[i].label);
  }
  assert.equal(computeResult(Array(16).fill(0), false).roleLabel, 'Volunteer / Lead Volunteer');
  assert.equal(computeResult(Array(16).fill(1), true).final, 16.5);
}
testInterview().catch(err => { console.error(err); process.exitCode = 1; });
