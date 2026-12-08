import type { Kysely } from 'kysely';
import type { BudgetLimit, BudgetsContext } from '../types';

// The budgets that no definitions file sets: the paid tools'.
export function readBuiltInBudgets(
  _db: Kysely<unknown>,
  context: BudgetsContext,
): Promise<readonly BudgetLimit[]> {
  return Promise.resolve(context.builtIn());
}
