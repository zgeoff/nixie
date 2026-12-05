import type { BudgetDefinition, FeatureBudgetSource } from '@heynixie/policy/budget';
import type { Kysely } from 'kysely';
import { readCardBudgets } from './read-card-budgets';

export interface CardBudgets {
  // the list that the server hands to core, which reads it without waiting
  readonly source: FeatureBudgetSource;

  // reads each card's budget again, after a card was added, changed or forgotten
  readonly refresh: () => Promise<void>;
}

// The rule parser reads the budgets of the features without waiting, so the wallet keeps the last
// list that it read. A refresh replaces it, and one runs at the start and after each change. The
// ledger reads the budgets through its own handle, so a charge sees a change at once.
export function createCardBudgets(db: Kysely<unknown>): CardBudgets {
  const state: { budgets: readonly BudgetDefinition[] } = { budgets: [] };

  return {
    source: { list: () => state.budgets, read: readCardBudgets },
    refresh: async () => {
      state.budgets = await readCardBudgets(db);
    },
  };
}
