import type { Projection } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { SPENDING_KINDS } from '../constants.ts';
import type { SpendingTables } from '../types.ts';
import { parseSpendingClear } from './parse-spending-clear.ts';

// A total holds no words of the user, so a forget leaves it.
export const REQUESTS_PROJECTION: Projection<SpendingTables> = {
  name: 'requests',
  version: 1,
  kinds: [SPENDING_KINDS.requested],
  reset: async (db) => {
    await db.deleteFrom('spending_requests').execute();
  },
  apply: async (db, event) => {
    await match(parseSpendingClear(event.kind, event.clear))
      .with({ kind: SPENDING_KINDS.requested }, async (requested) => {
        const clear = requested.clear;
        const micros = clear.micros ?? 0;
        const unpriced = clear.micros === null ? 1 : 0;

        await db
          .insertInto('spending_requests')
          .values({
            date: clear.date,
            provider: clear.provider,
            model: clear.model,
            subject_id: event.subject.id,
            micros,
            unpriced,
          })
          .onConflict((conflict) =>
            conflict.columns(['date', 'provider', 'model']).doUpdateSet((builder) => ({
              micros: builder('spending_requests.micros', '+', micros),
              unpriced: builder('spending_requests.unpriced', '+', unpriced),
            })),
          )
          .execute();
      })
      .otherwise(() => Promise.resolve());
  },
  forget: () => Promise.resolve(),
};
