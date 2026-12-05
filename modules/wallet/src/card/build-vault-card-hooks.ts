import { writeRecordsInTransaction } from '@heynixie/log/records';
import type { VaultCardHooks } from '@heynixie/vault';
import { walletBudgetSetCodec } from '../record/wallet-budget-set-codec';
import type { WalletContext, WalletTables } from '../types';

// the limit of a new card that sets none: 65 US dollars a month
const defaultMonthlyBudgetMicros = 65_000_000;

// What the vault needs from the wallet to hold a card: the record that sets a card's limit, written
// in the vault's own transaction, and the limits that the list shows.
export function buildVaultCardHooks(
  context: WalletContext,
  refreshBudgets: () => Promise<void>,
): VaultCardHooks {
  return {
    defaultMonthlyBudgetMicros,
    refreshBudgets,
    writeBudgetSet: async (tx, change) => {
      await writeRecordsInTransaction(tx, context.log, [
        {
          kind: walletBudgetSetCodec.kind,
          definitions: context.definitions(),
          payload: walletBudgetSetCodec.encode({
            account: change.account,
            budgetID: change.budgetID,
            limitMicros: change.limitMicros,
          }),
        },
      ]);
    },
    readMonthlyBudgets: async (reader) => {
      const rows = await reader
        .$extendTables<WalletTables>()
        .selectFrom('wallet_budgets')
        .select(['account', 'limit_micros'])
        .execute();

      return new Map(rows.map((row) => [row.account, row.limit_micros]));
    },
  };
}
