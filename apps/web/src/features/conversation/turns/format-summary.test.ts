import { expect, test } from 'bun:test';
import { formatSummary } from './format-summary.ts';

test.each([
  [165_000, 1200, ' · 165k → 1.2k tokens'],
  [165_000, null, ' · 165k tokens before'],
  [null, 1200, ' · 1.2k tokens after'],
  [null, null, ''],
])('it words a summary from %p to %p tokens', (tokensBefore, tokensAfter, expected) => {
  expect(formatSummary({ cause: 'threshold', tokensBefore, tokensAfter })).toBe(
    `A summary replaced the older messages for the model, which was nearly full${expected}`,
  );
});
