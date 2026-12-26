export function interviewSheet(questions, marks, tieBreaker = false) {
  const scores = Object.fromEntries(questions
    .filter(q => [0, 0.5, 1].includes(marks[q.id]))
    .map(q => [q.id, marks[q.id]]));
  const values = Object.values(scores);
  return {
    scores,
    count: values.length,
    complete: questions.length === 16 && values.length === 16,
    total: values.reduce((sum, mark) => sum + mark, tieBreaker ? 0.5 : 0)
  };
}
