import { expect, test } from 'bun:test';
import { toListedRates } from './to-listed-rates.ts';

function setupTest() {
  return {
    model: {
      id: 'orchard/pear-1',
      provider: 'openrouter',
      cost: { input: 2, output: 8, cacheRead: 0.2, cacheWrite: 2.5 },
    },
  };
}

test('it prices a cache write kept for an hour as any other cache write', () => {
  const ctx = setupTest();

  expect(toListedRates(ctx.model)).toStrictEqual({
    input: 2,
    cacheWrite: 2.5,
    cacheWrite1h: 2.5,
    cachedInput: 0.2,
    output: 8,
  });
});

test.each([
  { id: 'claude-fern-4', provider: 'anthropic' },
  { id: 'anthropic/claude-fern-4', provider: 'openrouter' },
])('it prices a cache write kept for an hour at twice the input for $id', (named) => {
  const ctx = setupTest();

  expect(toListedRates({ ...ctx.model, ...named })).toMatchObject({ cacheWrite1h: 4 });
});

test.each([
  { title: 'a model listed at 0', cost: { input: 0, output: 0 } },
  { title: 'a router listed below 0', cost: { input: -1, output: -1 } },
  { title: 'a model with only its input priced', cost: { input: 1, output: 0 } },
])('it knows no price for $title', (row) => {
  const ctx = setupTest();
  const rates = toListedRates({ ...ctx.model, cost: { ...ctx.model.cost, ...row.cost } });

  expect(rates).toBeNull();
});

test('it knows no price for a model with more than one step for long prompts', () => {
  const ctx = setupTest();
  const step = { input: 4, output: 16, cacheRead: 0.4, cacheWrite: 5 };

  const tiers = [
    { ...step, inputTokensAbove: 32_000 },
    { ...step, inputTokensAbove: 128_000 },
  ];

  expect(toListedRates({ ...ctx.model, cost: { ...ctx.model.cost, tiers } })).toBeNull();
});

test('it keeps the one step for long prompts', () => {
  const ctx = setupTest();
  const step = { input: 4, output: 16, cacheRead: 0.4, cacheWrite: 5, inputTokensAbove: 200_000 };
  const rates = toListedRates({ ...ctx.model, cost: { ...ctx.model.cost, tiers: [step] } });

  expect(rates?.longPrompt).toStrictEqual({
    input: 4,
    cacheWrite: 5,
    cacheWrite1h: 5,
    cachedInput: 0.4,
    output: 16,
    overTokens: 200_000,
  });
});

test('it prices a free model at nothing', () => {
  const ctx = setupTest();

  const rates = toListedRates({
    ...ctx.model,
    id: 'orchard/pear-1:free',
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  });

  expect(rates).toStrictEqual({
    input: 0,
    cacheWrite: 0,
    cacheWrite1h: 0,
    cachedInput: 0,
    output: 0,
  });
});
