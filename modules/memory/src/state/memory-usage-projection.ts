import type { Projection } from '@heynixie/kernel';
import { SURFACED_KIND } from '../constants.ts';
import type { MemoryTables } from '../types.ts';
import { parseSurfacedClear } from './parse-surfaced-clear.ts';
import { toOwnTables } from './to-own-tables.ts';

const COUNTED_IN = {
  search: 'searches',
  trigger: 'triggers',
  related: 'related',
} as const;

// How often each fact came up, and by which way.
export const memoryUsageProjection: Projection<MemoryTables> = {
  name: 'usage',
  version: 1,
  kinds: [SURFACED_KIND],
  reset: async (db) => {
    await toOwnTables(db).deleteFrom('memory_usage').execute();
  },
  apply: async (db, event) => {
    const own = toOwnTables(db);
    const reason = parseSurfacedClear(event.clear).reason;

    const unseen = {
      item_id: event.subject.id,
      searches: 0,
      triggers: 0,
      related: 0,
      first_at_ms: event.atMs,
      last_at_ms: null,
    };

    // A recall by ID counts as no way to come up, but the counts start from it.
    if (reason === 'named') {
      await own
        .insertInto('memory_usage')
        .values(unseen)
        .onConflict((conflict) => conflict.column('item_id').doNothing())
        .execute();

      return;
    }

    const column = COUNTED_IN[reason];

    await own
      .insertInto('memory_usage')
      .values({ ...unseen, last_at_ms: event.atMs, [column]: 1 })
      .onConflict((conflict) =>
        conflict.column('item_id').doUpdateSet((eb) => ({
          [column]: eb(`memory_usage.${column}`, '+', 1),
          last_at_ms: event.atMs,
        })),
      )
      .execute();
  },
  forget: async (db, envelope) => {
    await toOwnTables(db)
      .deleteFrom('memory_usage')
      .where('item_id', '=', envelope.subject.id)
      .execute();
  },
};
