import { expect, test } from 'bun:test';
import { formatCost } from './format-cost.ts';

test.each([
  { dollars: 1.2, unpriced: 0, text: '$1.20' },
  { dollars: 0, unpriced: 0, text: '$0.00' },
  { dollars: 1.2, unpriced: 2, text: 'at least $1.20' },
  { dollars: 0, unpriced: 1, text: 'unknown' },
  { dollars: 0.002, unpriced: 1, text: 'at least $0.002' },
  { dollars: 1.305007, unpriced: 2, text: 'at least $1.305007' },
])('it shows $dollars dollars with $unpriced uses of no known price as $text', (row) => {
  expect(formatCost(row.dollars, row.unpriced)).toBe(row.text);
});
