import { expect, test } from 'bun:test';
import { buildSchedule } from '../test-utils/build-schedule.ts';
import { toNormalizedSchedule } from './to-normalized-schedule.ts';

test('it gives a schedule with no hours null hours', () => {
  const normalized = toNormalizedSchedule(
    buildSchedule({ repeat: { frequency: 'daily', at: ['08:30'] } }),
  );

  expect(normalized).toStrictEqual({
    repeat: { frequency: 'daily', at: ['08:30'] },
    hours: null,
    zone: 'owner',
    catchUp: 'once',
  });
});

test('it keeps the hours of a schedule', () => {
  const normalized = toNormalizedSchedule(
    buildSchedule({
      repeat: { frequency: 'hourly' },
      hours: { from: '09:00', until: '17:00' },
      zone: 'UTC',
      catchUp: 'skip',
    }),
  );

  expect(normalized).toStrictEqual({
    repeat: { frequency: 'hourly' },
    hours: { from: '09:00', until: '17:00' },
    zone: 'UTC',
    catchUp: 'skip',
  });
});
