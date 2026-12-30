import { expect, test } from 'bun:test';
import { renderWeekLine } from './render-week-line.ts';

test.each([
  { total: 0, waiting: 0, line: 'Moments kept this week: 0.' },
  {
    total: 3,
    waiting: 1,
    line: 'Moments kept this week: 3. 1 is waiting for a reflection.',
  },
  {
    total: 2,
    waiting: 2,
    line: 'Moments kept this week: 2. 2 are waiting for a reflection.',
  },
])('it says: $line', (row) => {
  const line = renderWeekLine({ total: row.total, waitingForReflection: row.waiting });

  expect(line).toBe(row.line);
});
