import { parseStored } from '@heynixie/kernel';
import type { EventEnvelope, Projection } from '@heynixie/kernel';
import { z } from 'zod';
import { SEEN_KIND } from '../constants.ts';
import type { GoogleTables, ItemType } from '../types.ts';

// Every item that nixie showed. One whose words are gone keeps its row, so Google's item is still known
// by its digest.
export const itemsProjection: Projection<GoogleTables> = {
  name: 'items',
  version: 1,
  kinds: [SEEN_KIND],
  reset: async (db) => {
    await db.deleteFrom('google_items').execute();
  },
  apply: (db, event) => writeRow(db, event, event.eventID),
  forget: (db, event) => writeRow(db, event, null),
};

const seenClear = z.object({
  accountID: z.string().min(1),
  digest: z.string().min(1),
  version: z.string(),
});

const itemType: z.ZodType<ItemType> = z.enum([
  'google.message',
  'google.thread',
  'google.draft',
  'google.event',
  'google.file',
]);

async function writeRow(
  db: Parameters<Projection<GoogleTables>['forget']>[0],
  event: EventEnvelope,
  eventID: string | null,
): Promise<void> {
  const clear = parseStored(event.kind, seenClear, event.clear);

  const latest = {
    version: clear.version,
    seq: event.seq,
    event_id: eventID,
    shown_at_ms: event.atMs,
  };

  await db
    .insertInto('google_items')
    .values({
      ...latest,
      item_id: event.subject.id,
      type: itemType.parse(event.subject.type),
      account_id: clear.accountID,
      digest: clear.digest,
    })
    .onConflict((conflict) =>
      conflict
        .column('item_id')
        .doUpdateSet(latest)

        // The words of an older event can go after a newer one came.
        .where('google_items.seq', '<=', event.seq),
    )
    .execute();
}
