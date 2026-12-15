import { expect, test } from 'bun:test';
import { createBudget } from './create-budget.ts';

test('#createBudget counts a reservation once per key', () => {
  const budget = createBudget({ limitUnits: 100, usedUnits: 80 });

  budget.reserve('step-1', 5);
  budget.reserve('step-1', 5);

  expect(budget.usedUnits()).toBe(85);
});

test('#createBudget stops counting a released reservation', () => {
  const budget = createBudget({ limitUnits: 100, usedUnits: 80 });

  budget.reserve('step-1', 5);
  budget.release('step-1');

  expect(budget.usedUnits()).toBe(80);
});
