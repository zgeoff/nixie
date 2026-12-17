import { expect, test } from 'bun:test';
import { parseModelPrices } from './parse-model-prices.ts';

test('it reads prices into their typed shape, the 1-hour cache write price included', () => {
  expect(
    parseModelPrices({
      input: 1,
      cache_write: 1.25,
      cache_write_1h: 2,
      cached_input: 0.1,
      output: 5,
    }),
  ).toStrictEqual({
    kind: 'valid',
    prices: { input: 1, cacheWrite: 1.25, cacheWrite1h: 2, cachedInput: 0.1, output: 5 },
  });
});

test('it reads the long-prompt rates and the prompt length they start above', () => {
  expect(
    parseModelPrices({
      input: 0.1,
      cache_write: 0.125,
      cache_write_1h: 0.2,
      cached_input: 0.01,
      output: 0.5,
      long_prompt: {
        over_tokens: 100_000,
        input: 0.5,
        cache_write: 0.625,
        cache_write_1h: 1,
        cached_input: 0.05,
        output: 2.5,
      },
    }),
  ).toStrictEqual({
    kind: 'valid',
    prices: {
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
  });
});

test('it refuses long-prompt rates that leave out the output price', () => {
  expect(
    parseModelPrices({
      input: 0.1,
      cache_write: 0.125,
      cache_write_1h: 0.2,
      cached_input: 0.01,
      output: 0.5,
      long_prompt: {
        over_tokens: 100_000,
        input: 0.5,
        cache_write: 0.625,
        cache_write_1h: 1,
        cached_input: 0.05,
      },
    }),
  ).toStrictEqual({
    kind: 'invalid',
    issue: 'set long_prompt.output to a price of 0 or more dollars per million tokens',
  });
});

test('it refuses long-prompt rates whose prompt length is not a whole number of tokens', () => {
  expect(
    parseModelPrices({
      input: 0.1,
      cache_write: 0.125,
      cache_write_1h: 0.2,
      cached_input: 0.01,
      output: 0.5,
      long_prompt: {
        over_tokens: 100_000.5,
        input: 0.5,
        cache_write: 0.625,
        cache_write_1h: 1,
        cached_input: 0.05,
        output: 2.5,
      },
    }),
  ).toStrictEqual({
    kind: 'invalid',
    issue: 'set long_prompt.over_tokens to the prompt length in whole tokens above 0',
  });
});

test('it refuses a field the price table does not know, by its name, listing every field it takes', () => {
  expect(
    parseModelPrices({
      input: 0.1,
      cache_write: 0.125,
      cache_write_1h: 0.2,
      cached_input: 0.01,
      output: 0.5,
      long_prompt_over: 100_000,
    }),
  ).toStrictEqual({
    kind: 'invalid',
    issue:
      'remove long_prompt_over: the prices take input, cache_write, cache_write_1h, cached_input, output, long_prompt',
  });
});

test('it refuses a field the long prompt rates do not know, listing every field they take', () => {
  expect(
    parseModelPrices({
      input: 0.1,
      cache_write: 0.125,
      cache_write_1h: 0.2,
      cached_input: 0.01,
      output: 0.5,
      long_prompt: {
        input: 0.2,
        cache_write: 0.25,
        cache_write_1h: 0.4,
        cached_input: 0.02,
        output: 1,
        over_tokens: 200_000,
        bogus: 1,
      },
    }),
  ).toStrictEqual({
    kind: 'invalid',
    issue:
      'remove long_prompt.bogus: the prices take input, cache_write, cache_write_1h, cached_input, output, over_tokens',
  });
});

test('it refuses a negative price without repeating it', () => {
  expect(
    parseModelPrices({
      input: 1,
      cache_write: 1.25,
      cache_write_1h: 2,
      cached_input: -0.1,
      output: 5,
    }),
  ).toStrictEqual({
    kind: 'invalid',
    issue: 'set cached_input to a price of 0 or more dollars per million tokens',
  });
});

test.each([null, 'input=1', [1, 2]])('it refuses prices given as %p', (input) => {
  expect(parseModelPrices(input)).toStrictEqual({
    kind: 'invalid',
    issue: 'pass the prices as an object',
  });
});
