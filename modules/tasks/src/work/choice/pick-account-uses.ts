import type { SubjectRef, UseLimit } from '@heynixie/kernel';

// Holds a run to the task's accounts: of each type of account, only those it was given, and none of a
// type it was given none of, one that is connected later included.
export function pickAccountUses(
  given: readonly SubjectRef[],
  types: readonly string[],
): UseLimit[] {
  const all = new Set([...types, ...given.map((account) => account.type)]);

  return [...all].map((type) => ({
    type,
    in: given.filter((account) => account.type === type).map((account) => account.id),
  }));
}
