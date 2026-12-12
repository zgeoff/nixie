import { expect, test } from 'bun:test';
import { paidToolBudgets, paidToolNames } from './paid-tool-names';

test('it reads a day and a month budget for each paid tool from the starter budgets', () => {
  const ids = paidToolBudgets.map((budget) => budget.id).toSorted();

  expect(ids).toStrictEqual(
    paidToolNames.flatMap((name) => [`${name}-day`, `${name}-month`]).toSorted(),
  );
});

test('it takes the amounts of a paid tool from the starter budgets', () => {
  expect(paidToolBudgets).toContainEqual({
    id: 'image.draw-month',
    counts: 'tool:image.draw',
    limitMicros: 20_000_000,
    period: 'month',
  });
});
