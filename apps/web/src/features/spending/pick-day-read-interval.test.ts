import { expect, test } from 'bun:test';
import { pickDayReadInterval } from './pick-day-read-interval.ts';

test.each([
  { title: 'just after the day ends', dayEndsAtMs: 160_000, errorUpdatedAt: 0, picked: 61_000 },
  {
    title: 'soon when the day has ended by this clock alone',
    dayEndsAtMs: 99_000,
    errorUpdatedAt: 0,
    picked: 15_000,
  },
  {
    title: 'soon after a read at the end of the day failed',
    dayEndsAtMs: 160_000,
    errorUpdatedAt: 161_000,
    picked: 15_000,
  },
])('it reads again $title', (row) => {
  const last = {
    data: { dayEndsAtMs: row.dayEndsAtMs },
    dataUpdatedAt: 100_000,
    errorUpdatedAt: row.errorUpdatedAt,
  };

  expect(pickDayReadInterval(last)).toBe(row.picked);
});

test('it reads nothing again before the first answer', () => {
  expect(pickDayReadInterval({ data: undefined, dataUpdatedAt: 0, errorUpdatedAt: 0 })).toBe(false);
});
