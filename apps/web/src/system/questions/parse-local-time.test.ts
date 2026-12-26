import { expect, test } from 'bun:test';
import { parseLocalTime } from './parse-local-time.ts';

test.each([
  ['2031-05-09T18:00', 'Australia/Sydney', '2031-05-09T08:00:00Z'],
  ['2031-05-09T18:00', 'UTC', '2031-05-09T18:00:00Z'],
  ['2031-03-09T02:30', 'America/New_York', '2031-03-09T07:30:00Z'],
])('it reads %s on the clock of %s', (value, zone, expected) => {
  expect(parseLocalTime(value, zone)).toBe(Date.parse(expected));
});

test('it reads an empty picker as no time', () => {
  expect(parseLocalTime('', 'UTC')).toBeNull();
});
