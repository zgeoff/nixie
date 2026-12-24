import { expect, test } from 'bun:test';
import { formatMeter } from './format-meter.ts';

test.each([
  { meter: 'turns', used: 3, limit: 40, text: '3 of 40 turns' },
  { meter: 'turns', used: 1, limit: null, text: '1 turn' },
  { meter: 'turns', used: 0, limit: 1, text: '0 of 1 turn' },
  { meter: 'dollars', used: 0.5, limit: 2, text: '$0.50 of $2.00' },
  { meter: 'dollars', used: 0, limit: null, text: '$0.00' },
] as const)('it writes $used of $limit $meter as $text', (row) => {
  expect(formatMeter(row.meter, row.used, row.limit)).toBe(row.text);
});
