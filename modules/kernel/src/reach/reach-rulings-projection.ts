import { parseStored } from '@heynixie/events';
import type { Kysely } from 'kysely';
import type { Projection } from '../core-tier/types.ts';
import type { KernelTables } from '../schema/kernel-tables.ts';
import { REACH_RULED, REACH_RULED_CLEAR } from './constants.ts';

export async function createReachTables(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('kernel_reach_rulings')
    .addColumn('work', 'text', (column) => column.notNull())
    .addColumn('place', 'text', (column) => column.notNull())
    .addColumn('ruling', 'text', (column) => column.notNull())
    .addPrimaryKeyConstraint('kernel_reach_rulings_key', ['work', 'place'])
    .execute();
}

// Reads only clear fields, which an erase keeps, so a forget leaves every row as it was.
export const REACH_RULINGS_PROJECTION: Projection<KernelTables> = {
  name: 'kernel-reach-rulings',
  version: 1,
  kinds: [REACH_RULED],
  reset: async (db) => {
    await db.deleteFrom('kernel_reach_rulings').execute();
  },
  apply: async (db, event) => {
    const ruled = parseStored(REACH_RULED, REACH_RULED_CLEAR, event.clear);

    await db
      .insertInto('kernel_reach_rulings')
      .values({ work: ruled.work, place: ruled.place, ruling: ruled.ruling })
      .onConflict((conflict) =>
        conflict.columns(['work', 'place']).doUpdateSet({ ruling: ruled.ruling }),
      )
      .execute();
  },
  forget: () => Promise.resolve(),
};
