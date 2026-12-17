import type { BoundProjection } from '../types.ts';
import type { LedgerEntry } from './read-projection-ledger.ts';

export interface AbsentProjection {
  readonly owner: string;
  readonly name: string;
  readonly kind: string;
}

// Finds a projection the log once rebuilt that read one of the given kinds and is not installed
// now. Its rows may hold a copy of those events' content that only its own forget can clear.
export function findAbsentProjection(
  ledger: readonly LedgerEntry[],
  installed: readonly BoundProjection[],
  kinds: readonly string[],
): AbsentProjection | undefined {
  for (const entry of ledger) {
    const isInstalled = installed.some(
      (projection) => projection.owner === entry.owner && projection.name === entry.name,
    );

    const kind = entry.kinds.find((listed) => kinds.includes(listed));

    if (!isInstalled && kind !== undefined) {
      return { owner: entry.owner, name: entry.name, kind };
    }
  }

  return undefined;
}
