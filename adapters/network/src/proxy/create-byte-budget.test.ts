import { expect, test } from 'bun:test';
import { createByteBudget } from './create-byte-budget.ts';

test('it refuses what passes the limit until enough is given back', () => {
  const budget = createByteBudget(10);
  const giveBack = budget.take(6);
  const whileHeld = budget.take(5);

  giveBack?.();
  const after = budget.take(10);

  expect({ whileHeld, after }).toStrictEqual({ whileHeld: null, after: expect.toBeFunction() });
});
