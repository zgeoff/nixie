import type { Projection } from '@heynixie/kernel';
import { WEB_KINDS } from '../constants.ts';
import type { WebTables } from '../types.ts';
import { splitChunks } from '../utils/split-chunks.ts';
import { parseLinkedClear } from './parse-linked-clear.ts';

export const LINKS_PROJECTION: Projection<WebTables> = {
  name: 'links',
  version: 1,
  kinds: [WEB_KINDS.linked],
  reset: async (db) => {
    await db.deleteFrom('web_links').execute();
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
  },
  forget: async (db, event) => {
    await db.deleteFrom('web_links').where('event_id', '=', event.eventID).execute();
  },
};
