import type { Worker } from '@heynixie/core';
import { ENCODE_BATCH_ITEMS, ENCODE_EVERY_MS } from '../constants.ts';
import type { MemorySearch } from '../search/create-memory-search.ts';

// Encodes the items that have no vectors yet, outside any transaction, and keeps the vectors in
// process memory only. A failed encoding throws, so core reports it, and the next pass tries again.
export function buildEncodeWorker(search: MemorySearch): Worker {
  return {
    name: 'encode',
    everyMs: ENCODE_EVERY_MS,
    run: async (ctx) => {
      const pending = ctx.transaction((tx) => search.readPendingTexts(tx, ENCODE_BATCH_ITEMS));

      for (const item of pending) {
        if (ctx.signal.aborted) {
          return;
        }

        const vectors = await search.encodeDocument(item.text);

        search.setVectors(item.itemID, item.contentEventID, vectors);
      }
    },
  };
}
