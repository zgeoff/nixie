import { parseStored } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { SEEN_KIND } from '../constants.ts';
import type { GoogleScope } from '../types.ts';
import type { SeenItem } from './write-seen.ts';

const seenPayload = z.object({
  googleID: z.string().min(1),
  facts: z.record(z.string(), z.json()),
});

// The saved copy of an item, or null for one that nixie never showed, that you forgot, or whose words
// are gone.
export async function readSeen(
  tx: Pick<ReadTx<GoogleScope>, 'db' | 'readPayload'>,
  itemID: string,
): Promise<SeenItem | null> {
  const row = await tx.db
    .selectFrom('google_items')
    .selectAll()
    .where('item_id', '=', itemID)
    .executeTakeFirst();

  if (row === undefined || row.event_id === null) {
    return null;
  }

  const opened = await tx.readPayload(row.event_id);

  if (opened.kind !== 'present') {
    return null;
  }

  return {
    type: row.type,
    accountID: row.account_id,
    version: row.version,
    ...parseStored(SEEN_KIND, seenPayload, opened.payload),
  };
}
