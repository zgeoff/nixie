import type { ReadTransaction } from '@heynixie/storage';
import type { Selectable } from 'kysely';
import type { EventsTables } from '../types.ts';
import { EVENTS_OWNER } from './events-owner.ts';
import { readByChunk } from './read-by-chunk.ts';

export type LogRow = Selectable<EventsTables['events_log']>;

// Each event's log row, under its event ID. An ID the log doesn't hold has no entry.
export async function readLogRows(
  tx: ReadTransaction,
  eventIDs: readonly string[],
): Promise<ReadonlyMap<string, LogRow>> {
  const rows = await readByChunk(eventIDs, (chunk) =>
    EVENTS_OWNER.toTables(tx)
      .selectFrom('events_log')
      .selectAll()
      .where('event_id', 'in', chunk)
      .execute(),
  );

  return new Map(rows.map((row) => [row.event_id, row]));
}
