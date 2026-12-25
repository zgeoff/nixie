import { expect, test } from 'bun:test';
import { formatLateness } from './format-lateness.ts';

test.each([
  ['2027-03-09T02:59:00.000Z', null],
  ['2027-03-09T03:00:30.000Z', null],
  ['2027-03-09T03:01:00.000Z', null],
  ['2027-03-09T03:01:01.000Z', '1 min'],
  ['2027-03-09T04:39:20.000Z', '1 h 39 min'],
  ['2027-03-09T05:00:00.000Z', '2 h'],
  ['2027-03-10T07:00:00.000Z', '1 day 4 h'],
])('it formats a reminder that came at %s as %p', (cameAt, expected) => {
  expect(formatLateness(Date.parse('2027-03-09T03:00:00.000Z'), Date.parse(cameAt))).toBe(expected);
});
