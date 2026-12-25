import { expect, test } from 'bun:test';
import { findTimeFault } from './find-time-fault.ts';

test.each([
  { start: '2027-03-14T09:00:00Z', end: '2027-03-14T10:00:00Z', isFine: true },
  { start: '2027-03-14', end: '2027-03-15', isFine: true },
  { start: '2027-03-14T09:00:00+13:00', end: '2027-03-13T20:30:00Z', isFine: true },
  { start: '2027-03-14T09:00:00+13:00', end: '2027-03-13T20:00:00Z', isFine: false },
  { start: '2027-03-14', end: '2027-03-14', isFine: false },
  { start: '2027-03-14', end: '2027-03-15T10:00:00Z', isFine: false },
])('it finds $start to $end fine: $isFine', (row) => {
  expect(findTimeFault(row.start, row.end) === null).toBe(row.isFine);
});
