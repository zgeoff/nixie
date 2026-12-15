import type { Budget } from './types.ts';

export interface BudgetOptions {
  limitUnits: number;
  usedUnits: number;
}

// A reservation counts as used from the moment a purchase starts, so a second purchase checked
// while the first is still paying sees it. A failed purchase releases its reservation.
export function createBudget(options: BudgetOptions): Budget {
  const reserved = new Map<string, number>();

  return {
    limitUnits: options.limitUnits,
    usedUnits: () =>
      options.usedUnits + [...reserved.values()].reduce((sum, amount) => sum + amount, 0),
    reserve: (key, amountUnits) => {
      if (reserved.has(key)) {
        return false;
      }

      reserved.set(key, amountUnits);

      return true;
    },
    release: (key) => {
      reserved.delete(key);
    },
  };
}
