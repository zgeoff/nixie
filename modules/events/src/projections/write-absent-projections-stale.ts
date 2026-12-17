import type { Sql } from '@heynixie/storage';
import type { Projection } from '../types.ts';
import { readProjectionLedger } from './read-projection-ledger.ts';

// A projection the log once rebuilt but that is not installed now misses each new event of its
// kinds. Marking its ledger row stale makes the next sync that installs it rebuild it from the log,
// and keeps the row, so an erasure still sees that the projection read the kind.
export function writeAbsentProjectionsStale(
  sql: Sql,
  installed: readonly Projection[],
  kind: string,
): void {
  for (const entry of readProjectionLedger(sql)) {
    const isInstalled = installed.some(
      (projection) => projection.owner === entry.owner && projection.name === entry.name,
    );

    if (!isInstalled && entry.kinds.includes(kind)) {
      sql.run(
        'UPDATE events_projections SET stale = 1 WHERE owner = ? AND name = ?',
        entry.owner,
        entry.name,
      );
    }
  }
}
