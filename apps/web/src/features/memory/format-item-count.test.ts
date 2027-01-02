import { expect, test } from 'bun:test';
import { formatItemCount } from './format-item-count.ts';

test.each([
  [0, '0 items'],
  [1, '1 item'],
  [2, '2 items'],
])('it counts %i', (count, words) => {
  expect(formatItemCount(count)).toBe(words);
});
