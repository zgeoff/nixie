import { expect, test } from 'bun:test';
import { formatModelCost } from './format-model-cost.ts';

test.each([
  { dollars: 1.2, unpriced: 0, text: '$1.20' },
  { dollars: 0, unpriced: 0, text: '$0.00' },
  { dollars: 1.2, unpriced: 2, text: 'at least $1.20' },
  { dollars: 0, unpriced: 1, text: 'at least $0.00' },
])('it shows $dollars dollars with $unpriced requests of no known price as $text', (row) => {
  expect(formatModelCost(row.dollars, row.unpriced, null)).toBe(row.text);
});
