import type { WriteTransaction } from '@heynixie/storage';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import { stopTransactionMemory } from '../log/find-transaction-memory.ts';
import type { BoundProjection } from '../types.ts';
import { readProjectionLedger } from './read-projection-ledger.ts';
import type { LedgerEntry } from './types.ts';

// A projection that is not installed now misses each new event of its kinds, and each erasure of one.
// Marking its ledger row stale once makes the next sync that installs it rebuild it from the log.
// Returns the projections it marked.
export async function writeAbsentProjectionsStale(
  tx: WriteTransaction,
  installed: readonly BoundProjection[],
  kinds: readonly string[],
): Promise<readonly LedgerEntry[]> {
  const ledger = await readProjectionLedger(tx);

  const absent = ledger.filter(
    (entry) =>
      !entry.isStale &&
      entry.kinds.some((kind) => kinds.includes(kind)) &&
      !installed.some(
        (projection) => projection.owner === entry.owner && projection.name === entry.name,
      ),
  );

  for (const entry of absent) {
    stopTransactionMemory(tx);

    await EVENTS_OWNER.toTables(tx)
      .updateTable('events_projections')
      .set({ stale: 1 })
      .where('owner', '=', entry.owner)
      .where('name', '=', entry.name)
      .execute();
  }

  return absent;
}
