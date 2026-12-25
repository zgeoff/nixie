import { expect, test } from 'bun:test';
import { pickDayReadInterval } from './pick-day-read-interval.ts';

test.each([
  { title: 'just after the day ends', dayEndsInMs: 60_000, status: 'success', picked: 61_000 },
  {
    title: 'no sooner than 15 seconds later',
    dayEndsInMs: 2000,
    status: 'success',
    picked: 15_000,
  },
  { title: 'soon after a read that failed', dayEndsInMs: 60_000, status: 'error', picked: 15_000 },
] as const)('it reads again $title', (row) => {
  expect(pickDayReadInterval({ data: { dayEndsInMs: row.dayEndsInMs }, status: row.status })).toBe(
    row.picked,
  );
});

test('it reads nothing again before the first answer', () => {
  expect(pickDayReadInterval({ data: undefined, status: 'error' })).toBe(false);
});
