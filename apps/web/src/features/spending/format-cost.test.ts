import { expect, test } from 'bun:test';
import { formatCost } from './format-cost.ts';

test.each([
  { dollars: 1.2, unpriced: 0, text: '$1.20' },
  { dollars: 0, unpriced: 0, text: '$0.00' },
  { dollars: 1.2, unpriced: 2, text: 'at least $1.20' },
  { dollars: 0, unpriced: 1, text: 'at least $0.00' },
])('it shows $dollars dollars with $unpriced uses of no known price as $text', (row) => {
  expect(formatCost(row.dollars, row.unpriced, null)).toBe(row.text);
});
