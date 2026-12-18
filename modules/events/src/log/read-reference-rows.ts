import type { ReadTransaction } from '@heynixie/storage';
import type { Selectable } from 'kysely';
import type { EventsTables } from '../types.ts';
import { EVENTS_OWNER } from './events-owner.ts';
import { readByChunk } from './read-by-chunk.ts';

export type ReferenceRow = Pick<
  Selectable<EventsTables['events_references']>,
  'event_id' | 'role' | 'target_type' | 'target_id'
>;

// Each event's references in position order. An event with none has no entry.
export async function readReferenceRows(
  tx: ReadTransaction,
  eventIDs: readonly string[],
): Promise<ReadonlyMap<string, readonly ReferenceRow[]>> {
  const rows = await readByChunk(eventIDs, (chunk) =>
    EVENTS_OWNER.toTables(tx)
      .selectFrom('events_references')
      .select(['event_id', 'role', 'target_type', 'target_id'])
      .where('event_id', 'in', chunk)
      .orderBy('event_id')
      .orderBy('position')
      .execute(),
  );

  return Map.groupBy(rows, (row) => row.event_id);
}
