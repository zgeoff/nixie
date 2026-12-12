import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseBudgetFiles } from '@heynixie/policy/budget';
import { paidToolBudgets, paidToolNames } from './paid-tool-names';

function setupTest() {
  const path = join(
    import.meta.dir,
    '../../../../deploy/compose/definitions/budgets/paid-tools.yaml',
  );

  return { readStarterText: () => readFileSync(path, 'utf8') };
}

test('it holds a day and a month budget for each paid tool', () => {
  const ids = paidToolBudgets.map((budget) => budget.id).toSorted();

  expect(ids).toStrictEqual(
    paidToolNames.flatMap((name) => [`${name}-day`, `${name}-month`]).toSorted(),
  );
});

test('it ships a starter budgets file that holds the built-in budgets of the paid tools', () => {
  const ctx = setupTest();
  const parsed = parseBudgetFiles(new Map([['budgets/paid-tools.yaml', ctx.readStarterText()]]));

  expect(parsed).toStrictEqual({
    status: 'parsed',
    warnings: [],
    budgets: paidToolBudgets.map((budget) => ({ path: 'budgets/paid-tools.yaml', budget })),
  });
});
