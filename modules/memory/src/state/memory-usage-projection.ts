import type { Projection } from '@heynixie/kernel';
import { SURFACED_KIND } from '../constants.ts';
import type { MemoryTables } from '../types.ts';
import { parseSurfacedClear } from './parse-surfaced-clear.ts';
import { toOwnTables } from './to-own-tables.ts';

const COUNTED_IN = {
  search: 'searches',
  trigger: 'triggers',
  related: 'related',
  named: 'named',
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
    const column = COUNTED_IN[reason];
    const isNamed = reason === 'named';

    await own
      .insertInto('memory_usage')
      .values({
        item_id: event.subject.id,
        searches: 0,
        triggers: 0,
        related: 0,
        named: 0,
        first_at_ms: event.atMs,
        last_at_ms: isNamed ? null : event.atMs,
        [column]: 1,
      })
      .onConflict((conflict) =>
        conflict.column('item_id').doUpdateSet((eb) => ({
          [column]: eb(`memory_usage.${column}`, '+', 1),
          ...(isNamed ? {} : { last_at_ms: event.atMs }),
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
