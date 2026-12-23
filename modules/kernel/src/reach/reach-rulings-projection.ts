import type { Projection } from '../core-tier/types.ts';
import type { KernelTables } from '../schema/kernel-tables.ts';
import { REACH_RULED } from './constants.ts';
import { parseReachRuledClear } from './parse-reach-ruled-clear.ts';

// Reads only clear fields, which an erase keeps, so a forget leaves every row as it was.
export const REACH_RULINGS_PROJECTION: Projection<KernelTables> = {
  name: 'kernel-reach-rulings',
  version: 2,
  kinds: [REACH_RULED],
  reset: async (db) => {
    await db.deleteFrom('kernel_reach_rulings').execute();
  },
  apply: async (db, event) => {
    const ruled = parseReachRuledClear(event.clear);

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
