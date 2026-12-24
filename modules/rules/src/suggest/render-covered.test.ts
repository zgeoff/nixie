import { expect, test } from 'bun:test';
import { renderCovered } from './render-covered.ts';

test.each([
  [
    'three days of one month, in order',
    [Date.UTC(2031, 11, 9), Date.UTC(2031, 11, 2), Date.UTC(2031, 11, 11)],
    'UTC',
    '3 approvals: 2, 9 and 11 December',
  ],
  [
    'days of two months',
    [Date.UTC(2031, 10, 30), Date.UTC(2031, 11, 2), Date.UTC(2031, 11, 3)],
    'UTC',
    '3 approvals: 30 November, 2 and 3 December',
  ],
  [
    'a day once, by the calendar of the zone',
    [Date.UTC(2031, 11, 2, 20), Date.UTC(2031, 11, 3, 1)],
    'Australia/Sydney',
    '2 approvals: 3 December',
  ],
])('it names %s', (_title, approvedAtMs, zone, expected) => {
  expect(renderCovered(approvedAtMs, zone)).toBe(expected);
});
