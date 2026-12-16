import type { Worker } from '@heynixie/core';
import { ITEM_SUBJECT_TYPE, LAPSE_EVERY_MS } from '../constants.ts';

// Retires each active item whose end time has passed. Search already leaves such an item out, so
// a late pass changes only the item's state.
export function buildLapseWorker(): Worker {
  return {
    name: 'lapse',
    everyMs: LAPSE_EVERY_MS,
    run: (ctx) => {
      ctx.transaction((tx) => {
        const lapsed = tx.all(
          "SELECT item_id FROM memory_items WHERE state = 'active' AND until_ms IS NOT NULL AND until_ms <= ?",
          tx.nowMs,
        );

        for (const row of lapsed) {
          const itemID = row['item_id'];

          if (typeof itemID === 'string') {
            tx.append({
              kind: 'memory.retired',
              subject: { type: ITEM_SUBJECT_TYPE, id: itemID },
              payload: { isLapse: true },
            });
          }
        }
      });

      return Promise.resolve();
    },
  };
}
