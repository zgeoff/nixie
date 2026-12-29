import type { SubjectRef, UseLimit } from '@heynixie/kernel';

export function pickAccountLimits(
  accounts: readonly SubjectRef[] | null,
  types: readonly string[],
): UseLimit[] {
  return accounts === null
    ? []
    : [...new Set([...types, ...accounts.map((account) => account.type)])].map((type) => ({
        type,
        in: accounts.filter((account) => account.type === type).map((account) => account.id),
      }));
}
