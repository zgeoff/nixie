import type { Kysely } from 'kysely';
import type { BudgetDefinition } from './parse-budget-files';

// The budgets that one feature keeps for its own records, such as a budget for each of its items.
// The rule parser accepts a lift that names one, and the ledger reads its limit.
export interface FeatureBudgetSource {
  // the budgets that exist now, as of the feature's last refresh; the rule parser reads it without
  // waiting
  readonly list: () => readonly BudgetDefinition[];

  // the budgets that exist now, read through the caller's handle, so a charge never reads a limit
  // that a change just before it replaced
  readonly read: (db: Kysely<unknown>) => Promise<readonly BudgetDefinition[]>;
}

const sources = new Map<string, FeatureBudgetSource>();
const reserved = new Set<string>();

// The server clears the lists at the start of each server. It reserves the start of each budget ID
// that a feature makes, whether the feature is on or not, and a feature that is on adds its source
// once it starts. Each feature holds one source.
export const featureBudgets = {
  // Reserves the start of every budget ID that only a feature makes, so a budget file cannot define
  // one and a lift of one that no feature lists refuses when it is proposed.
  reservePrefix: (prefix: string): void => {
    reserved.add(prefix);
  },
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
    reserved.clear();
  },
  list: (): readonly BudgetDefinition[] => [...sources.values()].flatMap((source) => source.list()),
  read: async (db: Kysely<unknown>): Promise<readonly BudgetDefinition[]> => {
    const lists = await Promise.all([...sources.values()].map((source) => source.read(db)));

    return lists.flat();
  },
  listReservedPrefixes: (): readonly string[] => [...reserved],
};
