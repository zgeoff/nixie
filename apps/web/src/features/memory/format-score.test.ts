import { expect, test } from 'bun:test';
import { formatScore } from './format-score.ts';

test.each([
  ['no score', null, '–'],
  ['a strong match', 7.456, '7.46'],
  ['a match on a common word', 1.1e-6, '1.1e-6'],
  ['a score of zero', 0, '0.00'],
])('it formats %s', (_case, score, shown) => {
  expect(formatScore(score)).toBe(shown);
});
