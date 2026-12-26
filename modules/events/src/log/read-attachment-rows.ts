import type { ReadTransaction } from '@heynixie/storage';
import type { Selectable } from 'kysely';
import type { EventsTables } from '../types.ts';
import { EVENTS_OWNER } from './events-owner.ts';
import { readByChunk } from './read-by-chunk.ts';

export type AttachmentRow = Pick<
  Selectable<EventsTables['events_attachments']>,
  'event_id' | 'attachment_id' | 'size_bytes'
>;

// Each event's attachments in position order, without their content. An event with none has no
// entry.
export async function readAttachmentRows(
  tx: ReadTransaction,
  eventIDs: readonly string[],
): Promise<ReadonlyMap<string, readonly AttachmentRow[]>> {
  const rows = await readByChunk(eventIDs, (chunk) =>
    EVENTS_OWNER.toTables(tx)
      .selectFrom('events_attachments')
      .select(['event_id', 'attachment_id', 'size_bytes'])
      .where('event_id', 'in', chunk)
      .orderBy('event_id')
      .orderBy('position')
      .execute(),
  );

  return Map.groupBy(rows, (row) => row.event_id);
}
