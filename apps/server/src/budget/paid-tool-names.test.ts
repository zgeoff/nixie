import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildBuiltInBudgets } from '@heynixie/budgets';
import { parseBudgetFiles } from '@heynixie/policy/budget';
import { paidToolLimits, paidToolNames } from './paid-tool-names';

function setupTest() {
  const path = join(
    import.meta.dir,
    '../../../../deploy/compose/definitions/budgets/paid-tools.yaml',
  );

  return { readStarterText: () => readFileSync(path, 'utf8') };
}

test('it ships a starter budget for each paid tool, with the amounts that the built-in budgets hold', () => {
  const ctx = setupTest();
  const parsed = parseBudgetFiles(new Map([['budgets/paid-tools.yaml', ctx.readStarterText()]]));

  if (parsed.status === 'refused') {
    throw new Error(`the starter budgets do not parse: ${JSON.stringify(parsed.problems)}`);
  }

  const shipped = parsed.budgets
    .map((entry) => entry.budget)
    .toSorted((left, right) => (left.id < right.id ? -1 : 1));

  const builtIn = buildBuiltInBudgets(paidToolNames, paidToolLimits).toSorted((left, right) =>
    left.id < right.id ? -1 : 1,
  );

  expect({ warnings: parsed.warnings, shipped }).toStrictEqual({ warnings: [], shipped: builtIn });
});
