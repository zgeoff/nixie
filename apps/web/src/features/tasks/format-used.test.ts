import { expect, test } from 'bun:test';
import { formatUsed } from './format-used.ts';

test.each([
  { turns: 3, dollars: 0.12, unpriced: 0, text: '3 turns · $0.12' },
  { turns: 1, dollars: 1234.5, unpriced: 0, text: '1 turn · $1,234.50' },
  { turns: 0, dollars: 0, unpriced: 0, text: '0 turns · $0.00' },
  { turns: 2, dollars: 0.0004, unpriced: 0, text: '2 turns · $0.0004' },
  { turns: 4, dollars: 0.12, unpriced: 2, text: '4 turns · at least $0.12' },
  { turns: 4, dollars: 0.0004, unpriced: 2, text: '4 turns · at least $0.0004' },
  { turns: 2, dollars: null, unpriced: 2, text: '2 turns · cost unknown' },
  { turns: 2, dollars: 0, unpriced: 1, text: '2 turns · cost unknown' },
])('it writes $dollars dollars with $unpriced requests of no known price as $text', (row) => {
  expect(formatUsed({ turns: row.turns, dollars: row.dollars, unpriced: row.unpriced })).toBe(
    row.text,
  );
});
