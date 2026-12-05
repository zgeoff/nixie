import { featureBudgets } from '@heynixie/policy/budget';
import type { Kysely } from 'kysely';
import type { BudgetLimit, BudgetsContext } from '../types';

// The budgets that no definitions file sets: the paid tools' and the features' own. A feature's
// budgets come from its records at this moment, so a charge right after a change reads the change.
export async function readBuiltInBudgets(
  db: Kysely<unknown>,
  context: BudgetsContext,
): Promise<readonly BudgetLimit[]> {
  return [...context.builtIn(), ...(await featureBudgets.read(db))];
}
