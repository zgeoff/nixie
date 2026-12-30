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

test.each([
  [
    'a daily schedule with no times',
    { repeat: { frequency: 'daily' } },
    /needs the times of day it comes at: add repeat\.at, such as 09:00\.$/u,
    'repeat.at',
  ],
  [
    'an hourly schedule with times',
    { repeat: { frequency: 'hourly', at: ['09:00'] } },
    /so drop repeat\.at\. To limit it to a part of the day, set hours/u,
    'repeat.at',
  ],
  [
    'an nth weekday on a weekly schedule',
    { repeat: { frequency: 'weekly', byDay: [{ day: 'fri', nth: -1 }], at: ['09:00'] } },
    /can't name the nth weekday of a month\. Drop nth, or set frequency to monthly\.$/u,
    'repeat.byDay',
  ],
  [
    'a day of the month on a weekly schedule',
    { repeat: { frequency: 'weekly', byMonthDay: [1], at: ['09:00'] } },
    /so drop repeat\.byMonthDay, or set frequency to monthly\.$/u,
    'repeat.byMonthDay',
  ],
  [
    'an interval above 1 with no start date',
    { repeat: { frequency: 'weekly', interval: 2, byDay: ['mon'], at: ['09:00'] } },
    /^An interval above 1 counts from a start date: add repeat\.starts, such as 2026-11-23\.$/u,
    'repeat.starts',
  ],
  [
    'a weekly schedule with no day and no start date',
    { repeat: { frequency: 'weekly', at: ['09:00'] } },
    /comes on the weekday of its start date: add repeat\.starts, such as 2026-11-23\.$/u,
    'repeat.starts',
  ],
  [
    'a monthly schedule with no day and no start date',
    { repeat: { frequency: 'monthly', at: ['09:00'] } },
    /comes on the day of its start date: add repeat\.starts, such as 2026-11-23\.$/u,
    'repeat.starts',
  ],
  [
    'a day that no month has',
    { repeat: { frequency: 'yearly', byMonth: [2], byMonthDay: [30], at: ['09:00'] } },
    /^No time of this repeat comes in the next 400 days\. Check that its days, months and hours leave a time that exists/u,
    'repeat',
  ],
  [
    'a time outside the hours',
    { repeat: { frequency: 'daily', at: ['03:00'] }, hours: { from: '09:00', until: '17:00' } },
    /^No time of this repeat comes in the next 400 days\. Check that its days, months and hours leave a time that exists/u,
    'repeat',
  ],
  [
    'a minute schedule closer than the minimum gap',
    { repeat: { frequency: 'minutely', interval: 5, starts: '2026-11-21' } },
    /^Times must come at least 15 minutes apart, and 2 of these are closer\. Widen the interval, or drop a time from at\.$/u,
    'repeat',
  ],
  [
    'two times a day closer than the minimum gap',
    { repeat: { frequency: 'daily', at: ['09:00', '09:10'] } },
    /^Times must come at least 15 minutes apart, and 2 of these are closer\. Widen the interval, or drop a time from at\.$/u,
    'repeat',
  ],
])('it refuses %s', (_name, schedule, sentence, path) => {
  const ctx = setupTest();
  const refusal = ctx.check(schedule);

  expect(refusal).toStrictEqual({ path, sentence: expect.stringMatching(sentence) });
});

test('it accepts an hourly schedule that the hours limit', () => {
  const ctx = setupTest();

  const refusal = ctx.check({
    repeat: { frequency: 'hourly', byDay: ['mon', 'tue', 'wed', 'thu', 'fri'] },
    hours: { from: '09:00', until: '17:00' },
  });

  expect(refusal).toBeNull();
});

test('it counts the 400 days from the start date when that lies later than now', () => {
  const ctx = setupTest();

  const refusal = ctx.check({
    repeat: { frequency: 'daily', at: ['09:00'], starts: '2028-03-01' },
    zone: 'UTC',
  });

  expect(refusal).toBeNull();
});
