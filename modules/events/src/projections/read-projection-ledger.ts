import type { ReadTransaction } from '@heynixie/storage';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import { findTransactionMemory } from '../log/find-transaction-memory.ts';
import type { LedgerEntry } from './types.ts';

// Every projection the log has ever rebuilt, with the kinds it read at its last rebuild. A write
// transaction reads it once, until it changes the ledger.
export async function readProjectionLedger(tx: ReadTransaction): Promise<readonly LedgerEntry[]> {
  const known = findTransactionMemory(tx)?.ledger ?? null;

  if (known !== null) {
    return known;
  }

  const ledger = await readLedgerRows(tx);

  const memory = findTransactionMemory(tx);

  if (memory !== undefined) {
    memory.ledger = ledger;
  }

  return ledger;
}

async function readLedgerRows(tx: ReadTransaction): Promise<LedgerEntry[]> {
  const rows = await EVENTS_OWNER.toTables(tx)
    .selectFrom('events_projections')
    .select(['owner', 'name', 'kinds', 'stale'])
    .orderBy('owner')
    .orderBy('name')
    .execute();

  return rows.map((row) => ({
    owner: row.owner,
    name: row.name,
    kinds: parseKinds(row.kinds),
    isStale: row.stale === 1,
  }));
}

function parseKinds(text: string): string[] {
  const parsed: unknown = JSON.parse(text);

  if (!Array.isArray(parsed)) {
    throw new TypeError('a projection ledger row holds kinds that are not a list');
  }

  return Array.from(parsed, (kind: unknown) => kind).filter(
    (kind): kind is string => typeof kind === 'string',
  );
}
