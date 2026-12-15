import type { Budget } from './types.ts';

export interface BudgetOptions {
  limitUnits: number;
  usedUnits: number;
}

export function createBudget(options: BudgetOptions): Budget {
  const spent = new Map<string, number>();

  return {
    limitUnits: options.limitUnits,
    usedUnits: () =>
      options.usedUnits + [...spent.values()].reduce((sum, amount) => sum + amount, 0),
    spend: (key, amountUnits) => {
      if (!spent.has(key)) {
        spent.set(key, amountUnits);
      }
    },
  };
}
