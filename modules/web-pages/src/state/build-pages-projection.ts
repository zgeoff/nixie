import type { EventEnvelope, Projection } from '@heynixie/kernel';
import { WEB_KINDS } from '../constants.ts';
import type { WebTables } from '../types.ts';
import { parseFetchedClear } from './parse-fetched-clear.ts';

// onForgotten runs when you forget a page, and never when its words go for room. A rebuild runs it
// again for each page that was forgotten, so it only drops what memory holds.
export function buildPagesProjection(onForgotten: () => void): Projection<WebTables> {
  return {
    name: 'pages',
    version: 1,
    kinds: [WEB_KINDS.fetched],
    reset: async (db) => {
      await db.deleteFrom('web_pages').execute();
    },
    apply: async (db, event) => {
      await db
        .insertInto('web_pages')
        .values({ ...buildPageRow(event), is_dropped: 0 })
        .execute();
    },

    // A page that went for room keeps its row, so its ID can say so.
    forget: async (db, event) => {
      if (event.payload.kind === 'erased' && event.payload.why === 'dropped') {
        await db
          .insertInto('web_pages')
          .values({ ...buildPageRow(event), is_dropped: 1 })
          .onConflict((conflict) => conflict.column('page_id').doUpdateSet({ is_dropped: 1 }))
          .execute();
      } else {
        await db.deleteFrom('web_pages').where('page_id', '=', event.subject.id).execute();

        onForgotten();
      }
    },
  };
}

function buildPageRow(event: EventEnvelope): Omit<WebTables['web_pages'], 'is_dropped'> {
  const clear = parseFetchedClear(event.clear);

  return {
    page_id: event.subject.id,
    transcript_id: clear.transcriptID,
    event_id: event.eventID,
    seq: event.seq,
    stored_at_ms: event.atMs,
    status: clear.status,
    content_type: clear.contentType,
    bytes: clear.bytes,
    is_truncated: clear.isTruncated ? 1 : 0,
    sent_key: clear.sentKey,
    final_key: clear.finalKey,
  };
}
