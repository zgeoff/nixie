import { buildOwner } from '@heynixie/storage';
import type { Kysely } from 'kysely';
import type { Projection } from '../types.ts';

interface KeyedTables {
  keyed_items: { key: string; set_seq: number; value: string };
}

export const KEYED_OWNER = buildOwner<KeyedTables>('keyed', [
  {
    name: 'create-items',
    up: async (db: Kysely<unknown>) => {
      await db.schema
        .createTable('keyed_items')
        .addColumn('key', 'text', (column) => column.primaryKey())
        .addColumn('set_seq', 'integer', (column) => column.notNull())
        .addColumn('value', 'text', (column) => column.notNull())
        .execute();
    },
  },
]);

// Keeps one row per subject, which each keyed.set replaces. forget leaves what apply then forget
// would leave at the erased event's place in order: it clears the row unless a later set wrote it.
export function buildKeyedProjection(version: number): Projection<KeyedTables> {
  return {
    name: 'items',
    version,
    kinds: ['keyed.set'],
    reset: async (db) => {
      await db.deleteFrom('keyed_items').execute();
    },
    apply: async (db, event) => {
      const raw = event.data['value'];
      const value = typeof raw === 'string' ? raw : JSON.stringify(raw);

      await db
        .insertInto('keyed_items')
        .values({ key: event.subject.id, set_seq: event.seq, value })
        .onConflict((conflict) =>
          conflict.column('key').doUpdateSet((eb) => ({
            set_seq: eb.ref('excluded.set_seq'),
            value: eb.ref('excluded.value'),
          })),
        )
        .execute();
    },
    forget: async (db, event) => {
      await db
        .deleteFrom('keyed_items')
        .where('key', '=', event.subject.id)
        .where('set_seq', '<=', event.seq)
        .execute();
    },
  };
}
