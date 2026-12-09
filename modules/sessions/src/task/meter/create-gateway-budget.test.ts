import { expect, test } from 'bun:test';
import { createGatewayBudget } from './create-gateway-budget';

test('it never aborts its signal and prices no call', async () => {
  const budget = createGatewayBudget();

  await budget.onCall({
    uncachedInputTokens: 1_000_000,
    cacheReadTokens: 0,
    cacheWrite5mTokens: 0,
    cacheWrite1hTokens: 0,
    outputTokens: 1_000_000,
  });

  expect({
    isAborted: budget.signal.aborted,
    spent: budget.getSpentDollars(),
  }).toStrictEqual({ isAborted: false, spent: 0 });
});
