import type { Projection } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { SPENDING_KINDS } from '../constants.ts';
import type { SpendingTables } from '../types.ts';
import { parseSpendingClear } from './parse-spending-clear.ts';

// A rate holds no words of the user, so a forget leaves it.
export const RATES_PROJECTION: Projection<SpendingTables> = {
  name: 'rates',
  version: 1,
  kinds: [SPENDING_KINDS.rateRead],
  reset: async (db) => {
    await db.deleteFrom('spending_rates').execute();
  },
  apply: async (db, event) => {
    await match(parseSpendingClear(event.kind, event.clear))
      .with({ kind: SPENDING_KINDS.rateRead }, async (read) => {
        const row = {
          subject_id: event.subject.id,
          dollars: read.clear.dollars,
          date: read.clear.date,
        };

        await db
          .insertInto('spending_rates')
          .values({ currency: read.clear.currency, ...row })
          .onConflict((conflict) => conflict.column('currency').doUpdateSet(row))
          .execute();
      })
      .otherwise(() => Promise.resolve());
  },
  forget: () => Promise.resolve(),
};
