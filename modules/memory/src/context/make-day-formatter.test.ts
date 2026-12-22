import { expect, test } from 'bun:test';
import { makeDayFormatter } from './make-day-formatter.ts';

test.each([
  { name: 'this year with no year', atMs: Date.parse('2027-05-08T13:59:00Z'), day: '8 May' },
  { name: 'in the zone of the user', atMs: Date.parse('2027-05-08T14:00:00Z'), day: '9 May' },
  {
    name: 'of another year there with its year',
    atMs: Date.parse('2026-12-31T12:00:00Z'),
    day: '31 Dec 2026',
  },
  {
    name: 'of this year there, though not in UTC',
    atMs: Date.parse('2026-12-31T13:00:00Z'),
    day: '1 Jan',
  },
])('it formats a day $name', (row) => {
  const formatDay = makeDayFormatter('Australia/Sydney', Date.parse('2027-05-10T00:00:00Z'));

  expect(formatDay(row.atMs)).toBe(row.day);
});
