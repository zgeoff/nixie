import type { BudgetDefinition } from './parse-budget-files';

// The budgets that one feature keeps for its own records, such as a budget for each of its items.
// The rule parser accepts a lift that names one, and the ledger reads its limit.
export interface FeatureBudgetSource {
  // the budgets that exist now; read at each use, because the feature's records change
  readonly list: () => readonly BudgetDefinition[];

  // the start of every budget ID that only this feature makes, so a budget file cannot define one
  readonly reservedPrefix: string;
}

const sources = new Map<string, FeatureBudgetSource>();

// The server clears the list at the start of each server, and a feature that is on adds its source
// once it starts. Each feature holds one source.
export const featureBudgets = {
  add: (feature: string, source: FeatureBudgetSource): void => {
    sources.set(feature, source);
  },

  // Removes the feature's source only while it is still the given one, so a later server's source
  // stays.
  remove: (feature: string, source: FeatureBudgetSource): void => {
    if (sources.get(feature) === source) {
      sources.delete(feature);
    }
  },
  clear: (): void => {
    sources.clear();
  },
  list: (): readonly BudgetDefinition[] => [...sources.values()].flatMap((source) => source.list()),
  listReservedPrefixes: (): readonly string[] =>
    [...sources.values()].map((source) => source.reservedPrefix),
};
