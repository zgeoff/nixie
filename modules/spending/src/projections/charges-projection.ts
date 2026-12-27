import type { Projection } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { SPENDING_KINDS } from '../constants.ts';
import type { SpendingTables } from '../types.ts';
import { parseSpendingClear } from './parse-spending-clear.ts';

// A charge holds no words of the user, so a forget leaves it.
export const CHARGES_PROJECTION: Projection<SpendingTables> = {
  name: 'charges',
  version: 2,
  kinds: [SPENDING_KINDS.charged, SPENDING_KINDS.credited, SPENDING_KINDS.priced],
  reset: async (db) => {
    await db.deleteFrom('spending_charges').execute();
  },
  apply: async (db, event) => {
    await match(parseSpendingClear(event.kind, event.clear))
      .with({ kind: SPENDING_KINDS.charged }, async (charged) => {
        const row = {
          subject_id: event.subject.id,
          seq: event.seq,
          date: charged.clear.date,
          micros: charged.clear.micros,
          at_ms: event.atMs,
          is_credited: 0,
        };

        // Only a key whose charge was taken back is charged again.
        await db
          .insertInto('spending_charges')
          .values({ tool: charged.clear.tool, key: charged.clear.key, ...row })
          .onConflict((conflict) => conflict.columns(['tool', 'key']).doUpdateSet(row))
          .execute();
      })
      .with({ kind: SPENDING_KINDS.priced }, async (priced) => {
        await db
          .updateTable('spending_charges')
          .set({ micros: priced.clear.micros })
          .where('tool', '=', priced.clear.tool)
          .where('key', '=', priced.clear.key)
          .execute();
      })
      .with({ kind: SPENDING_KINDS.credited }, async (credited) => {
        await db
          .updateTable('spending_charges')
          .set({ is_credited: 1 })
          .where('tool', '=', credited.clear.tool)
          .where('key', '=', credited.clear.key)
          .execute();
      })
      .otherwise(() => Promise.resolve());
  },
  forget: () => Promise.resolve(),
};
