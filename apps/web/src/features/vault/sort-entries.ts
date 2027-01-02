import type { VaultEntry } from './types.ts';

// The entries by name, then those with no name, then the forgotten ones. nixie lists the entry that
// changed last at the end, and a row must not move from under what it shows, such as a recovery code.
export function sortEntries(entries: readonly VaultEntry[]): readonly VaultEntry[] {
  return entries.toSorted(
    (first, second) =>
      getRank(first) - getRank(second) ||
      (first.label ?? '').localeCompare(second.label ?? '') ||
      first.entryID.localeCompare(second.entryID),
  );
}

function getRank(entry: VaultEntry): number {
  if (entry.isForgotten) {
    return 2;
  }

  return entry.label === null ? 1 : 0;
}
