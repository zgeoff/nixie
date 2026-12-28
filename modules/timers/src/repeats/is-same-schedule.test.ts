import { expect, test } from 'bun:test';
import { isSameSchedule } from './is-same-schedule.ts';

test.each([
  ['weekday', { byDay: ['mon'] }, { byDay: ['mon', { day: 'mon' }] }],
  [
    'ordinal weekday',
    { byDay: [{ day: 'fri', nth: -1 }] },
    {
      byDay: [
        { day: 'fri', nth: -1 },
        { day: 'fri', nth: -1 },
      ],
    },
  ],
  ['month day', { byMonthDay: [-1, 2] }, { byMonthDay: [2, -1, -1] }],
  ['month', { byMonth: [3, 11] }, { byMonth: [11, 3, 11] }],
] as const)('it ignores a duplicate %s', (_name, single, repeated) => {
  const repeat = { frequency: 'monthly', starts: '2027-03-01', at: ['09:00'] } as const;
  const schedule = { zone: 'UTC', catchUp: 'once' } as const;

  const same = isSameSchedule(
    { ...schedule, repeat: { ...repeat, ...single } },
    { ...schedule, repeat: { ...repeat, ...repeated } },
  );

  expect(same).toBe(true);
});

test('it distinguishes the last Friday from the first and last Fridays', () => {
  const repeat = { frequency: 'monthly', at: ['09:00'] } as const;
  const schedule = { zone: 'UTC', catchUp: 'once' } as const;
  const last = { day: 'fri', nth: -1 } as const;

  const same = isSameSchedule(
    { ...schedule, repeat: { ...repeat, byDay: [last] } },
    { ...schedule, repeat: { ...repeat, byDay: [{ day: 'fri', nth: 1 }, last] } },
  );

  expect(same).toBe(false);
});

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
