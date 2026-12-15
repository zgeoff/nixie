import { expect, test } from 'bun:test';
import { createBudget } from './create-budget.ts';

test('#createBudget counts a spend once per key', () => {
  const budget = createBudget({ limitUnits: 100, usedUnits: 80 });

  budget.spend('step-1', 5);
  budget.spend('step-1', 5);

  expect(budget.usedUnits()).toBe(85);
});
