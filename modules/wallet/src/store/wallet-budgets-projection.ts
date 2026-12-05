import type { Projection } from '@heynixie/log/records';
import { walletBudgetSetCodec } from '../record/wallet-budget-set-codec';
import type { WalletTables } from '../types';

// One row per card budget, which holds the newest limit that its card was given
export const walletBudgetsProjection: Projection = {
  table: 'wallet_budgets',
  keyColumn: 'budget_id',
  fold: async (tx, record) => {
    if (record.kind !== walletBudgetSetCodec.kind) {
      return [];
    }

    const set = walletBudgetSetCodec.decode(record.payload);

    await tx
      .$extendTables<WalletTables>()
      .insertInto('wallet_budgets')
      .values({
        budget_id: set.budgetID,
        account: set.account,
        limit_micros: set.limitMicros,
        updated_sequence: record.sequence,
      })
      .onConflict((conflict) =>
        conflict.column('budget_id').doUpdateSet({
          limit_micros: set.limitMicros,
          updated_sequence: record.sequence,
        }),
      )
      .execute();

    return [set.budgetID];
  },
};
