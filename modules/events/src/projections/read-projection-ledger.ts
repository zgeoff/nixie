import type { ReadTransaction } from '@heynixie/storage';
import { EVENTS_OWNER } from '../log/events-owner.ts';

export interface LedgerEntry {
  readonly owner: string;
  readonly name: string;
  readonly kinds: readonly string[];
}

// Every projection the log has ever rebuilt, with the kinds it read at its last rebuild.
export async function readProjectionLedger(tx: ReadTransaction): Promise<LedgerEntry[]> {
  const rows = await EVENTS_OWNER.toTables(tx)
    .selectFrom('events_projections')
    .select(['owner', 'name', 'kinds'])
    .orderBy('owner')
    .orderBy('name')
    .execute();

  return rows.map((row) => ({ owner: row.owner, name: row.name, kinds: parseKinds(row.kinds) }));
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
