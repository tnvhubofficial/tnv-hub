import { recommendedRole } from '../../../server/lib/tnvRoles.mjs';

// Default 16-question set from tnv-selection-next/lib/question-set.ts
export function computeResult(scores: readonly (number | null)[], tieBreaker: boolean) {
  const base = scores.reduce<number>((sum, s) => sum + (s ?? 0), 0);
  const final = base + (tieBreaker ? 0.5 : 0);
  return { base, final, roleLabel: recommendedRole(final) };
}
