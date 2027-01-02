import { expect, test } from 'bun:test';
import { formatDuration } from './format-duration.ts';

test.each([
  [-5, '0.0s'],
  [12_340, '12.3s'],
  [125_900, '2m 5s'],
])('it writes %d ms as %s', (durationMs, words) => {
  expect(formatDuration(durationMs)).toBe(words);
});
