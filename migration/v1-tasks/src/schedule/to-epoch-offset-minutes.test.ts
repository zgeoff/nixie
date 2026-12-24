import { expect, test } from 'bun:test';
import { toEpochOffsetMinutes } from './to-epoch-offset-minutes';

test.each([
  ['Australia/Sydney', 600],
  ['America/New_York', -300],
  ['UTC', 0],
  ['owner', 60],
])('it counts the minutes that %s was from UTC as 1970 began', (zone, minutes) => {
  const trigger = { schedule: { every: 'minute', zone } };

  expect(toEpochOffsetMinutes({ trigger }, 'Europe/London')).toBe(minutes);
});

test('it counts none for a trigger with no zone', () => {
  expect(toEpochOffsetMinutes({ trigger: { at: '2026-03-02T09:00:00Z' } }, 'UTC')).toBe(0);
});
