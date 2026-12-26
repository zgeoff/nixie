import { expect, test } from 'bun:test';
import { formatForgetCounts } from './format-forget-counts.ts';

test.each([
  [{ forgotten: 0, left: 3 }, '0 items forgotten, 3 left.'],
  [{ forgotten: 1, left: 1 }, '1 item forgotten, 1 left.'],
])('it says of %p that %s', (progress, words) => {
  expect(formatForgetCounts(progress)).toBe(words);
});
