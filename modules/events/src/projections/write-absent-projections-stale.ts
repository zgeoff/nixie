import type { WriteTransaction } from '@heynixie/storage';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import { stopTransactionMemory } from '../log/find-transaction-memory.ts';
import type { BoundProjection } from '../types.ts';
import { readProjectionLedger } from './read-projection-ledger.ts';
import type { LedgerEntry } from './types.ts';

// A projection the log once rebuilt but that is not installed now misses each new event of its
// kinds, and each erasure of one. Marking its ledger row stale makes the next sync that installs it
// rebuild it from the log. One that its installed owner dropped has no way back, so its row goes.
export async function writeAbsentProjectionsStale(
  tx: WriteTransaction,
  installed: readonly BoundProjection[],
  kinds: readonly string[],
): Promise<readonly LedgerEntry[]> {
  const ledger = await readProjectionLedger(tx);

  const absent = ledger.filter(
    (entry) =>
      entry.kinds.some((kind) => kinds.includes(kind)) &&
      !installed.some(
        (projection) => projection.owner === entry.owner && projection.name === entry.name,
      ),
  );

  const isRetired = (entry: LedgerEntry) =>
    installed.some((projection) => projection.owner === entry.owner);

  for (const entry of absent) {
    stopTransactionMemory(tx);

    const db = EVENTS_OWNER.toTables(tx);

    if (isRetired(entry)) {
      await db
        .deleteFrom('events_projections')
        .where('owner', '=', entry.owner)
        .where('name', '=', entry.name)
        .execute();
    } else {
      await db
        .updateTable('events_projections')
        .set({ stale: 1 })
        .where('owner', '=', entry.owner)
        .where('name', '=', entry.name)
        .execute();
    }
  }

  return absent.filter((entry) => !isRetired(entry));
}
