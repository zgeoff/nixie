import type { BudgetDefinition, FeatureBudgetSource } from '@heynixie/policy/budget';
import type { Kysely } from 'kysely';
import { readCardBudgets } from './read-card-budgets';

export interface CardBudgets {
  // the list that the server hands to core, which reads it without waiting
  readonly source: FeatureBudgetSource;

  // reads each card's budget again, after a card was added, changed or forgotten
  readonly refresh: () => Promise<void>;
}

// Core reads the budgets of the features at each use and cannot wait, so the wallet keeps the last
// list that it read. A refresh replaces it, and one runs at the start and after each change.
export function createCardBudgets(db: Kysely<unknown>): CardBudgets {
  const state: { budgets: readonly BudgetDefinition[] } = { budgets: [] };

  return {
    source: { reservedPrefix: 'card-', list: () => state.budgets },
    refresh: async () => {
      state.budgets = await readCardBudgets(db);
    },
  };
}
