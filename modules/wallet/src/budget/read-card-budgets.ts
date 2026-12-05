import type { BudgetDefinition } from '@heynixie/policy/budget';
import type { Kysely } from 'kysely';
import type { WalletTables } from '../types';

// The budget of each card that the vault still holds: one that counts spend in a month, at the
// limit that the card was last given. A forgotten card has no budget, so no rule's lift names it.
export async function readCardBudgets(db: Kysely<unknown>): Promise<readonly BudgetDefinition[]> {
  const rows = await db
    .$extendTables<WalletTables>()
    .selectFrom('wallet_budgets')
    .innerJoin('vault_entries', 'vault_entries.account', 'wallet_budgets.account')
    .select(['wallet_budgets.budget_id', 'wallet_budgets.limit_micros'])
    .where('vault_entries.kind', '=', 'card')
    .where('vault_entries.state', '!=', 'forgotten')
    .orderBy('wallet_budgets.budget_id')
    .execute();

  return rows.map((row) => ({
    id: row.budget_id,
    counts: 'spend',
    limitMicros: row.limit_micros,
    period: 'month',
  }));
}
