import type { Projection } from '@heynixie/kernel';
import type { Kysely } from 'kysely';
import { WEB_KINDS } from '../constants.ts';
import type { WebTables } from '../types.ts';
import { splitChunks } from '../utils/split-chunks.ts';
import { parseLinkedClear } from './parse-linked-clear.ts';
import type { LinkedClear } from './parse-linked-clear.ts';

export const LINKS_PROJECTION: Projection<WebTables> = {
  name: 'links',
  version: 1,
  kinds: [WEB_KINDS.linked],
  reset: async (db) => {
    await db.deleteFrom('web_links').execute();
    await db.deleteFrom('web_last_link').execute();
  },
  apply: async (db, event) => {
    const clear = parseLinkedClear(event.clear);

    const rows = clear.urlKeys.map((urlKey, place) => ({
      number: clear.firstNumber + place,
      transcript_id: clear.transcriptID,
      links_id: event.subject.id,
      event_id: event.eventID,
      place,
      url_key: urlKey,
    }));

    for (const chunk of splitChunks(rows)) {
      await db.insertInto('web_links').values(chunk).execute();
    }

    await writeLastNumber(db, clear);
  },
  forget: async (db, event) => {
    await db.deleteFrom('web_links').where('event_id', '=', event.eventID).execute();

    // A number never comes back, so an ID that the assistant still remembers opens no other page.
    await writeLastNumber(db, parseLinkedClear(event.clear));
  },
};

async function writeLastNumber(db: Kysely<WebTables>, linked: LinkedClear): Promise<void> {
  const number = linked.firstNumber + linked.urlKeys.length - 1;

  await db
    .insertInto('web_last_link')
    .values({ id: 1, number })
    .onConflict((conflict) =>
      conflict.column('id').doUpdateSet({ number }).where('web_last_link.number', '<', number),
    )
    .execute();
}
