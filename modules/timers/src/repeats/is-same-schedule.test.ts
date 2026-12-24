import { expect, test } from 'bun:test';
import { isSameSchedule } from './is-same-schedule.ts';

test('it takes a schedule with its defaults written out as the same', () => {
  const isSame = isSameSchedule(
    {
      repeat: { frequency: 'weekly', byDay: ['fri'], at: ['09:00'] },
      zone: 'UTC',
      catchUp: 'once',
    },
    {
      catchUp: 'once',
      zone: 'UTC',
      repeat: { at: ['09:00'], byDay: [{ day: 'fri' }], interval: 1, frequency: 'weekly' },
    },
  );

  expect(isSame).toBe(true);
});

test('it tells apart two schedules that differ in their zone alone', () => {
  const isSame = isSameSchedule(
    { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'America/New_York', catchUp: 'once' },
    { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'America/Lima', catchUp: 'once' },
  );

  expect(isSame).toBe(false);
});
