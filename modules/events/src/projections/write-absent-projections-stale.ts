import type { WriteTransaction } from '@heynixie/storage';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import { stopTransactionMemory } from '../log/find-transaction-memory.ts';
import type { BoundProjection } from '../types.ts';
import { readProjectionLedger } from './read-projection-ledger.ts';

// A projection the log once rebuilt but that is not installed now misses each new event of its
// kinds. Marking its ledger row stale makes the next sync that installs it rebuild it from the log,
// and keeps the row, so an erasure still sees that the projection read the kind.
export async function writeAbsentProjectionsStale(
  tx: WriteTransaction,
  installed: readonly BoundProjection[],
  kind: string,
): Promise<void> {
  for (const entry of await readProjectionLedger(tx)) {
    const isInstalled = installed.some(
      (projection) => projection.owner === entry.owner && projection.name === entry.name,
    );

    if (!isInstalled && entry.kinds.includes(kind)) {
      stopTransactionMemory(tx);

      await EVENTS_OWNER.toTables(tx)
        .updateTable('events_projections')
        .set({ stale: 1 })
        .where('owner', '=', entry.owner)
        .where('name', '=', entry.name)
        .execute();
    }
  }
}
