import type { Worker } from '@heynixie/kernel';
import { DAY_MS } from '../constants.ts';
import type { GoogleScope } from '../types.ts';

// Erases the words of each item that nixie last showed longer ago than it keeps them. The results that
// quote the item stay, and so does its row.
export function buildDropOldCopies(keepSeenMs: number): Worker<GoogleScope> {
  return {
    name: 'drop-old-copies',
    everyMs: DAY_MS,
    runsWhileHeld: true,
    work: async (context) => {
      const old = await context.read((tx) =>
        tx.db
          .selectFrom('google_items')
          .select(['item_id', 'type'])
          .where('event_id', 'is not', null)
          .where('shown_at_ms', '<', context.atMs - keepSeenMs)
          .orderBy('shown_at_ms')
          .execute(),
      );

      for (const row of old) {
        if (context.closing.aborted) {
          return;
        }

        await context.write((tx) => tx.dropWords({ type: row.type, id: row.item_id }));
      }
    },
  };
}
