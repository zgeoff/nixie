import { expect, test } from 'bun:test';
import { renderProfilePrices } from './render-profile-prices.ts';

test('it names every rate that a profile wrote, the ones for a long prompt too', () => {
  const text = renderProfilePrices('plum', {
    prices: {
      input: 3,
      output: 15,
      cached_input: 0.3,
      cache_write: 3.75,
      cache_write_1h: 6,
      long_prompt: { over_tokens: 200_000, input: 6, output: 22.5 },
    },
  });

  expect(text).toBe(
    'plum: $3 in, $15 out, $0.3 read from the cache, $3.75 written to the cache, $6 written to the cache for an hour; past 200000 tokens, $6 in, $22.5 out',
  );
});

test('it says that a profile had no price', () => {
  const text = renderProfilePrices('fig', { provider_pin: 'plot-b' });

  expect(text).toBe('fig (pinned): no price');
});

test('it repeats no text from a price or a pin, where a misplaced key could sit', () => {
  const text = renderProfilePrices('plum', {
    provider_pin: 'plum-secret-1',
    prices: {
      input: 'plum-secret-2',
      output: 2,
      long_prompt: { over_tokens: 'plum-secret-3', input: 'plum-secret-4', output: 4 },
    },
  });

  expect(text).toBe(
    'plum (pinned): $(not a number) in, $2 out; past (not a number) tokens, $(not a number) in, $4 out',
  );
});
