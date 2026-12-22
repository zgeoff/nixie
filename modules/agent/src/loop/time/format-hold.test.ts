import { expect, test } from 'bun:test';
import { formatHold } from './format-hold.ts';

test.each([
  {
    from: '2026-03-10T09:00:00Z',
    to: '2026-03-10T11:30:00Z',
    text: 'You were held from 09:00 to 11:30 (2 h 30 min).',
  },
  {
    from: '2026-03-10T23:00:00Z',
    to: '2026-03-11T01:00:00Z',
    text: 'You were held from 10 Mar 23:00 to 11 Mar 01:00 (2 h).',
  },
  {
    from: '2026-12-31T23:00:00Z',
    to: '2027-01-02T03:00:00Z',
    text: 'You were held from 31 Dec 2026 23:00 to 2 Jan 2027 03:00 (1 day 4 h).',
  },
])('it writes a hold from $from to $to as v1 did', (row) => {
  expect(formatHold(Date.parse(row.from), Date.parse(row.to), 'UTC')).toBe(row.text);
});
