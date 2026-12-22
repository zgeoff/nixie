import type { ReadTransaction } from '@heynixie/storage';
import { ERASED_KIND } from '../constants.ts';
import { EVENTS_OWNER } from './events-owner.ts';
import { readByChunk } from './read-by-chunk.ts';

// Who erased each event, by its event ID, from the log's own record of the erasure. An event
// imported as erased has none.
export async function readErasers(
  tx: ReadTransaction,
  eventIDs: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const rows = await readByChunk(eventIDs, (chunk) =>
    EVENTS_OWNER.toTables(tx)
      .selectFrom('events_references')
      .innerJoin('events_log', 'events_log.event_id', 'events_references.event_id')
      .select(['events_references.target_id', 'events_log.actor_id'])
      .where('events_references.target_type', '=', 'events.event')
      .where('events_references.target_id', 'in', chunk)
      .where('events_references.role', '=', 'erases')
      .where('events_log.kind', '=', ERASED_KIND)
      .execute(),
  );

  return new Map(rows.map((row) => [row.target_id, row.actor_id]));
}
