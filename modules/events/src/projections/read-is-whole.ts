import type { ReadTransaction } from '@heynixie/storage';
import { EVENTS_OWNER } from '../log/events-owner.ts';

// Whether no projection of the owner is marked as one that skipped an event.
export async function readIsWhole(tx: ReadTransaction, owner: string): Promise<boolean> {
  const marked = await EVENTS_OWNER.toTables(tx)
    .selectFrom('events_projections')
    .select('name')
    .where('owner', '=', owner)
    .where('stale', '=', 1)
    .executeTakeFirst();

  return marked === undefined;
}
