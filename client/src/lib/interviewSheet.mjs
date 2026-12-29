import { computeResult } from '../utils/selectionScoring.ts';

export function interviewSheet(questions, marks, tieBreaker = false) {
  const scores = Object.fromEntries(questions
    .filter(q => [0, 0.5, 1].includes(marks[q.id]))
    .map(q => [q.id, marks[q.id]]));
  const values = Object.values(scores);
  const missing = questions.flatMap((q, i) => scores[q.id] === undefined ? ['Q' + (i + 1)] : []);
  const result = computeResult(values, tieBreaker);
  return {
    missing,
    recommendedRole: result.roleLabel,
    scores,
    count: values.length,
    complete: questions.length === 16 && values.length === 16,
    total: result.final
  };
}
