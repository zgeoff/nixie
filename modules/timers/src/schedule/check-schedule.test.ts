import { expect, test } from 'bun:test';
import { buildSchedule } from '../test-utils/build-schedule.ts';
import { checkSchedule } from './check-schedule.ts';

function setupTest() {
  return {
    check: (schedule: Record<string, unknown>) =>
      checkSchedule(buildSchedule(schedule), {
        nowMs: Date.parse('2026-11-21T01:00:00Z'),
        ownerZone: 'Australia/Sydney',
        minGapMinutes: 15,
      }),
  };
}

test('it fills the start date with the local date of now and sorts the times', () => {
  const ctx = setupTest();
  const checked = ctx.check({ repeat: { frequency: 'daily', at: ['17:00', '09:00', '17:00'] } });

  expect(checked).toStrictEqual({
    status: 'ok',
    schedule: {
      repeat: { frequency: 'daily', at: ['09:00', '17:00'], starts: '2026-11-21' },
      zone: 'owner',
      catchUp: 'once',
    },
  });
});

test('it keeps a start date it is given', () => {
  const ctx = setupTest();

  const checked = ctx.check({
    repeat: {
      frequency: 'weekly',
      interval: 2,
      byDay: ['mon'],
      at: ['09:00'],
      starts: '2026-11-09',
    },
  });

  expect(checked).toMatchObject({ status: 'ok', schedule: { repeat: { starts: '2026-11-09' } } });
});

test.each([
  [
    'a daily schedule with no times',
    { repeat: { frequency: 'daily' } },
    'AT_REQUIRED',
    'repeat.at',
  ],
  [
    'an hourly schedule with times',
    { repeat: { frequency: 'hourly', at: ['09:00'] } },
    'AT_NOT_ALLOWED',
    'repeat.at',
  ],
  [
    'an nth weekday on a weekly schedule',
    { repeat: { frequency: 'weekly', byDay: [{ day: 'fri', nth: -1 }], at: ['09:00'] } },
    'NTH_NOT_ALLOWED',
    'repeat.byDay',
  ],
  [
    'a day of the month on a weekly schedule',
    { repeat: { frequency: 'weekly', byMonthDay: [1], at: ['09:00'] } },
    'BY_MONTH_DAY_NOT_ALLOWED',
    'repeat.byMonthDay',
  ],
  [
    'an interval above 1 with no start date',
    { repeat: { frequency: 'weekly', interval: 2, byDay: ['mon'], at: ['09:00'] } },
    'STARTS_REQUIRED',
    'repeat.starts',
  ],
  [
    'a weekly schedule with no day and no start date',
    { repeat: { frequency: 'weekly', at: ['09:00'] } },
    'STARTS_REQUIRED',
    'repeat.starts',
  ],
  [
    'a monthly schedule with no day and no start date',
    { repeat: { frequency: 'monthly', at: ['09:00'] } },
    'STARTS_REQUIRED',
    'repeat.starts',
  ],
  [
    'a day that no month has',
    { repeat: { frequency: 'yearly', byMonth: [2], byMonthDay: [30], at: ['09:00'] } },
    'NO_FIRE',
    'repeat',
  ],
  [
    'a time outside the hours',
    { repeat: { frequency: 'daily', at: ['03:00'] }, hours: { from: '09:00', until: '17:00' } },
    'NO_FIRE',
    'repeat',
  ],
  [
    'a minute schedule closer than the minimum gap',
    { repeat: { frequency: 'minutely', interval: 5, starts: '2026-11-21' } },
    'MIN_GAP',
    'repeat',
  ],
  [
    'two times a day closer than the minimum gap',
    { repeat: { frequency: 'daily', at: ['09:00', '09:10'] } },
    'MIN_GAP',
    'repeat',
  ],
])('it refuses %s', (_name, schedule, code, path) => {
  const ctx = setupTest();
  const checked = ctx.check(schedule);

  expect(checked).toMatchObject({ status: 'refused', code, path });

  expect(checked).toStrictEqual({
    status: 'refused',
    code: expect.any(String),
    path,
    sentence: expect.stringMatching(/\.$/u),
  });
});

test('it accepts an hourly schedule that the hours limit', () => {
  const ctx = setupTest();

  const checked = ctx.check({
    repeat: { frequency: 'hourly', byDay: ['mon', 'tue', 'wed', 'thu', 'fri'] },
    hours: { from: '09:00', until: '17:00' },
  });

  expect(checked.status).toBe('ok');
});

test('it counts the 400 days from the start date when that lies later than now', () => {
  const ctx = setupTest();

  const checked = ctx.check({
    repeat: { frequency: 'daily', at: ['09:00'], starts: '2028-03-01' },
    zone: 'UTC',
  });

  expect(checked.status).toBe('ok');
});

test.each([
  [
    'times that a later change of the clocks brings together',
    { repeat: { frequency: 'daily', at: ['01:59', '03:00'] }, zone: 'America/New_York' },
    'On 2027-03-14 the clocks change, and 2 fires of this schedule lie less than 15 minutes apart. Move or drop a time from at.',
  ],
  [
    'close times late in a long list',
    {
      repeat: {
        frequency: 'daily',
        at: [
          ...Array.from({ length: 22 }, (_, index) => `${String(index).padStart(2, '0')}:00`),
          ...Array.from({ length: 22 }, (_, index) => `${String(index).padStart(2, '0')}:20`),
          ...Array.from({ length: 22 }, (_, index) => `${String(index).padStart(2, '0')}:40`),
          '22:00',
          '22:05',
        ],
        starts: '2026-11-22',
      },
      zone: 'UTC',
    },
    'A schedule fires at most every 15 minutes, and 2 of its next fires lie closer than that. Widen the interval, or drop a time from at.',
  ],
  [
    'times on both sides of a midnight days ahead',
    {
      repeat: {
        frequency: 'weekly',
        byDay: ['sun', 'mon'],
        at: [
          '00:01',
          ...Array.from({ length: 22 }, (_, index) => `${String(index + 1).padStart(2, '0')}:00`),
          ...Array.from({ length: 22 }, (_, index) => `${String(index + 1).padStart(2, '0')}:30`),
          '23:58',
        ],
        starts: '2026-11-23',
      },
      zone: 'UTC',
    },
    'A schedule fires at most every 15 minutes, and 2 of its next fires lie closer than that. Widen the interval, or drop a time from at.',
  ],
])('it refuses %s, and says what to change', (_name, schedule, sentence) => {
  const ctx = setupTest();
  const checked = ctx.check(schedule);

  expect(checked).toStrictEqual({ status: 'refused', code: 'MIN_GAP', path: 'repeat', sentence });
});

test('it accepts times that a change of the clocks brings no closer than the minimum gap', () => {
  const ctx = setupTest();

  const checked = ctx.check({
    repeat: { frequency: 'daily', at: ['01:30', '02:30', '03:15'] },
    zone: 'America/New_York',
  });

  expect(checked.status).toBe('ok');
});
