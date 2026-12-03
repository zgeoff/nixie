import { expect, test } from 'bun:test';
import { countContextTokens } from './count-context-tokens';

test('it counts fresh input, cache reads and cache writes as the context', () => {
  expect(
    countContextTokens({
      uncachedInputTokens: 300,
      cacheReadTokens: 38_000,
      cacheWrite5mTokens: 700,
      cacheWrite1hTokens: 2000,
      outputTokens: 50,
    }),
  ).toBe(41_000);
});

test('it counts a call that reported no cache usage by its input alone', () => {
  expect(
    countContextTokens({
      uncachedInputTokens: 300,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 50,
    }),
  ).toBe(300);
});
