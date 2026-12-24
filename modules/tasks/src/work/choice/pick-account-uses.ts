import type { SubjectRef, UseLimit } from '@heynixie/kernel';

// Holds a run to the task's accounts: of each type of account, only those it was given, and none of a
// type it was given none of.
export function pickAccountUses(
  given: readonly SubjectRef[],
  known: readonly SubjectRef[],
): UseLimit[] {
  const types = new Set([...known, ...given].map((account) => account.type));

  return [...types].map((type) => ({
    type,
    in: given.filter((account) => account.type === type).map((account) => account.id),
  }));
}
