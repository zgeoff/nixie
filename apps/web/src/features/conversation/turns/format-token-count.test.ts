import { expect, test } from 'bun:test';
import { formatTokenCount } from './format-token-count.ts';

test.each([
  [0, '0'],
  [850, '850'],
  [1000, '1k'],
  [1250, '1.3k'],
  [41_200, '41k'],
  [400_000, '400k'],
  [999_600, '1M'],
  [1_250_000, '1.3M'],
])('it shortens %d tokens to %s', (tokens, expected) => {
  expect(formatTokenCount(tokens)).toBe(expected);
});
