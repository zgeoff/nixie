import { expect, test } from 'bun:test';
import { buildUsageCost } from './build-usage-cost.ts';

function setupTest() {
  return {
    usage: { inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 },
    prices: { input: 5, cacheWrite: 6.25, cacheWrite1h: 10, cachedInput: 0.5, output: 25 },
    steppedPrices: {
      input: 0.1,
      cacheWrite: 0.125,
      cacheWrite1h: 0.2,
      cachedInput: 0.01,
      output: 0.5,
      longPrompt: {
        overTokens: 100_000,
        input: 0.5,
        cacheWrite: 0.625,
        cacheWrite1h: 1,
        cachedInput: 0.05,
        output: 2.5,
      },
    },
  };
}

test('it prices the 1-hour cache writes of a mixed call at the 1-hour price and the rest at the 5-minute price', () => {
  const ctx = setupTest();

  const cost = buildUsageCost(
    { ...ctx.usage, cacheWriteTokens: 3000, cacheWriteHourTokens: 1000 },
    ctx.prices,
  );

  expect(cost).toBeCloseTo(0.0225, 12);
});

test('it prices every cache write at the 5-minute price when none is reported for an hour', () => {
  const ctx = setupTest();

  const cost = buildUsageCost(
    { inputTokens: 10, cacheReadTokens: 50_000, cacheWriteTokens: 3000, outputTokens: 200 },
    ctx.prices,
  );

  expect(cost).toBeCloseTo(0.0488, 10);
});

test.each([
  ['a 100,000-token prompt of input at the base rate', { inputTokens: 100_000 }, 0.01],
  ['a 100,001-token prompt of input at the long-prompt rate', { inputTokens: 100_001 }, 0.0500005],
  [
    'a 100,000-token prompt of cache writes at the base rate',
    { cacheWriteTokens: 100_000 },
    0.0125,
  ],
  [
    'a 100,001-token prompt of cache writes at the long-prompt rate',
    { cacheWriteTokens: 100_001 },
    0.062500625,
  ],
  ['a 100,000-token prompt of cache reads at the base rate', { cacheReadTokens: 100_000 }, 0.001],
  [
    'a 100,001-token prompt of cache reads at the long-prompt rate',
    { cacheReadTokens: 100_001 },
    0.00500005,
  ],
  [
    'the output of a 100,000-token prompt at the base rate',
    { inputTokens: 100_000, outputTokens: 1000 },
    0.0105,
  ],
  [
    'the output of a 100,001-token prompt at the long-prompt rate',
    { inputTokens: 100_001, outputTokens: 1000 },
    0.0525005,
  ],
])('it prices %s', (_label, usage, expected) => {
  const ctx = setupTest();

  expect(buildUsageCost({ ...ctx.usage, ...usage }, ctx.steppedPrices)).toBeCloseTo(expected, 12);
});

test('it counts the cache reads and cache writes toward the prompt length that picks the rates', () => {
  const ctx = setupTest();

  const cost = buildUsageCost(
    { inputTokens: 40_000, cacheReadTokens: 40_000, cacheWriteTokens: 20_001, outputTokens: 0 },
    ctx.steppedPrices,
  );

  expect(cost).toBeCloseTo(0.034500625, 12);
});

test('it prices a long prompt at the base rates when the table holds no long-prompt rates', () => {
  const ctx = setupTest();
  const cost = buildUsageCost({ ...ctx.usage, inputTokens: 200_000 }, ctx.prices);

  expect(cost).toBeCloseTo(1, 12);
});
