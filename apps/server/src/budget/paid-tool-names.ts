import type { BudgetLimit } from '@heynixie/budgets';
import { parseBudgetFiles } from '@heynixie/policy/budget';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import starterText from '../../../../deploy/compose/definitions/budgets/paid-tools.yaml' with { type: 'text' };

// The tools that charge a price for each call. Each takes the built-in budgets `<name>-day` and
// `<name>-month`, so a tool joins this list in the change that gives it `paid`.
export const paidToolNames: readonly string[] = ['web.search', 'image.draw', 'audio.listen'];

// The built-in budgets of the paid tools, read from the starter budgets file, so a deployment whose
// definitions leave that file out keeps the same amounts.
export const paidToolBudgets: readonly BudgetLimit[] = readStarterBudgets(
  z.string().parse(starterText),
);

function readStarterBudgets(text: string): readonly BudgetLimit[] {
  const parsed = parseBudgetFiles(new Map([['budgets/paid-tools.yaml', text]]));

  invariant(parsed.status === 'parsed', 'the starter budgets of the paid tools parse');

  return parsed.budgets.map((entry) => entry.budget);
}
