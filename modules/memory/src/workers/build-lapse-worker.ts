import type { Worker } from '@heynixie/kernel';
import { LAPSE_EVERY_MS, MEMORY_CLEAR_KEY, MEMORY_ITEM_TYPE } from '../constants.ts';
import type { MemoryItems } from '../items/build-memory-items.ts';
import type { MemoryScope } from '../types.ts';

// Retires each active item whose end time has passed. A lapse is no actor's choice, so it gives no
// notice; search already leaves the item out from its end time.
export function buildLapseWorker(items: MemoryItems): Worker<MemoryScope> {
  return {
    name: 'lapse',
    runsWhileHeld: true,
    everyMs: LAPSE_EVERY_MS,
    work: async (ctx) => {
      await ctx.write(async (tx) => {
        const due = await tx.db
          .selectFrom('memory_item_items as item')
          .innerJoin('memory_facts as facts', (join) =>
            join
              .onRef('facts.item_id', '=', 'item.item_id')
              .onRef('facts.version', '=', 'item.version'),
          )
          .select(['item.item_id', 'item.version'])
          .where('item.is_retired', '=', 0)
          .where('item.is_forgotten', '=', 0)
          .where('facts.until_ms', '<=', ctx.atMs)
          .execute();

        for (const row of due) {
          const item = { type: MEMORY_ITEM_TYPE, id: row.item_id } as const;

          await items.retire(tx, item, row.version, {
            clear: { [MEMORY_CLEAR_KEY]: { lapse: true } },
          });

          await tx.withdrawQuestions(item);
        }
      });
    },
  };
}
