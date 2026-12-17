import { expect, test } from 'bun:test';
import type { ProviderProfile } from '../types.ts';
import { makeUsagePricer } from './make-usage-pricer.ts';

function setupTest() {
  const profile: ProviderProfile = {
    api: 'anthropic-messages',
    model: 'claude-test-1',
    baseURL: 'https://model.test',
    credential: { kind: 'api_key' },
    effort: 'medium',
    cacheLifetime: 'short',
  };

  return {
    profile,
    source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
  };
}

test('it prices the cache writes of a short cache lifetime at the 5-minute price', () => {
  const ctx = setupTest();

  const price = makeUsagePricer(ctx.profile, {
    input: 5,
    cacheWrite: 6.25,
    cacheWrite1h: 10,
    cachedInput: 0.5,
    output: 25,
  });

  expect(
    price?.(
      { inputTokens: 10, cacheReadTokens: 50_000, cacheWriteTokens: 3000, outputTokens: 200 },
      ctx.source,
    ),
  ).toBeCloseTo(0.0488, 10);
});

test('it prices the cache writes of a long cache lifetime at the 1-hour price', () => {
  const ctx = setupTest();

  const price = makeUsagePricer(
    { ...ctx.profile, cacheLifetime: 'long' },
    {
      input: 5,
      cacheWrite: 6.25,
      cacheWrite1h: 10,
      cachedInput: 0.5,
      output: 25,
    },
  );

  expect(
    price?.(
      { inputTokens: 10, cacheReadTokens: 50_000, cacheWriteTokens: 3000, outputTokens: 200 },
      ctx.source,
    ),
  ).toBeCloseTo(0.06005, 10);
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

  const price = makeUsagePricer(ctx.profile, {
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
  });

  expect(
    price?.(
      { inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0, ...usage },
      ctx.source,
    ),
  ).toBeCloseTo(expected, 12);
});

test('it counts the cache reads and cache writes toward the prompt length that picks the rates', () => {
  const ctx = setupTest();

  const price = makeUsagePricer(ctx.profile, {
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
  });

  expect(
    price?.(
      { inputTokens: 40_000, cacheReadTokens: 40_000, cacheWriteTokens: 20_001, outputTokens: 0 },
      ctx.source,
    ),
  ).toBeCloseTo(0.034500625, 12);
});

test('it prices a long prompt at the base rates when the table holds no long-prompt rates', () => {
  const ctx = setupTest();

  const price = makeUsagePricer(ctx.profile, {
    input: 0.1,
    cacheWrite: 0.125,
    cacheWrite1h: 0.2,
    cachedInput: 0.01,
    output: 0.5,
  });

  expect(
    price?.(
      { inputTokens: 200_000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 1000 },
      ctx.source,
    ),
  ).toBeCloseTo(0.0205, 12);
});

test("it prices no answer from a model other than the profile's", () => {
  const ctx = setupTest();

  const price = makeUsagePricer(ctx.profile, {
    input: 5,
    cacheWrite: 6.25,
    cacheWrite1h: 10,
    cachedInput: 0.5,
    output: 25,
  });

  expect(
    price?.(
      { inputTokens: 1000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 100 },
      { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-other-2' },
    ),
  ).toBeNull();
});

test('it gives no pricer for a profile with no prices', () => {
  const ctx = setupTest();

  expect(makeUsagePricer(ctx.profile, null)).toBeNull();
});
