import { expect, test } from 'bun:test';
import { buildSchedule } from '../test-utils/build-schedule.ts';
import { formatTiming } from './format-timing.ts';

test.each([
  [
    { repeat: { frequency: 'weekly', byDay: ['mon', 'mon', 'tue'], at: ['08:00'] } },
    'every Monday and Tuesday at 08:00 (Australia/Sydney)',
  ],
  [
    { repeat: { frequency: 'weekly', byDay: [{ day: 'fri' }, 'mon', 'fri'], at: ['08:00'] } },
    'every Friday and Monday at 08:00 (Australia/Sydney)',
  ],
  [
    {
      repeat: {
        frequency: 'weekly',
        byDay: ['mon', 'tue', 'wed', 'thu', 'fri', { day: 'mon' }],
        at: ['08:00'],
      },
    },
    'every weekday at 08:00 (Australia/Sydney)',
  ],
  [
    {
      repeat: {
        frequency: 'monthly',
        byDay: [
          { day: 'fri', nth: -1 },
          { day: 'fri', nth: 1 },
          { day: 'fri', nth: -1 },
        ],
        at: ['08:00'],
      },
    },
    'every month, on the last Friday and the first Friday at 08:00 (Australia/Sydney)',
  ],
  [
    { repeat: { frequency: 'monthly', byMonthDay: [31, 31], at: ['09:00'] } },
    'every month, on day 31 (skipping shorter months) at 09:00 (Australia/Sydney)',
  ],
  [
    { repeat: { frequency: 'yearly', byMonth: [9, 3, 9], byMonthDay: [15, 1, 15], at: ['08:00'] } },
    'every year, on day 15 and day 1, in September and March at 08:00 (Australia/Sydney)',
  ],
  [
    { repeat: { frequency: 'daily', at: ['18:30', '08:00', '18:30'] } },
    'every day at 18:30 and 08:00 (Australia/Sydney)',
  ],
  [{ repeat: { frequency: 'daily', at: ['06:30'] } }, 'every day at 06:30 (Australia/Sydney)'],
  [
    { repeat: { frequency: 'weekly', byDay: ['fri'], at: ['08:00'] } },
    'every Friday at 08:00 (Australia/Sydney)',
  ],
  [
    { repeat: { frequency: 'minutely', interval: 45, starts: '2027-03-01' } },
    'every 45 minutes from Mon 1 Mar 2027 (Australia/Sydney)',
  ],
  [
    { repeat: { frequency: 'minutely', interval: 30, starts: '1970-01-01' } },
    'every 30 minutes (Australia/Sydney)',
  ],
  [
    { repeat: { frequency: 'hourly', interval: 2, starts: '1970-01-01' } },
    'every 2 hours (Australia/Sydney)',
  ],
  [
    { repeat: { frequency: 'hourly', interval: 2, starts: '2027-03-01' } },
    'every 2 hours from Mon 1 Mar 2027 (Australia/Sydney)',
  ],
  [{ repeat: { frequency: 'hourly' } }, 'every hour (Australia/Sydney)'],
  [
    { repeat: { frequency: 'hourly' }, hours: { from: '09:00', until: '17:00' } },
    'every hour between 09:00 and 17:00 (Australia/Sydney)',
  ],
  [
    { repeat: { frequency: 'daily', at: ['08:00', '13:00', '18:30'] } },
    'every day at 08:00, 13:00 and 18:30 (Australia/Sydney)',
  ],
  [
    { repeat: { frequency: 'monthly', byDay: [{ day: 'fri', nth: -1 }], at: ['18:00'] } },
    'every month, on the last Friday at 18:00 (Australia/Sydney)',
  ],
  [
    { repeat: { frequency: 'monthly', byDay: [{ day: 'fri', nth: -2 }], at: ['18:00'] } },
    'every month, on the second to last Friday at 18:00 (Australia/Sydney)',
  ],
  [
    { repeat: { frequency: 'monthly', byDay: [{ day: 'tue', nth: 2 }], at: ['09:00'] } },
    'every month, on the second Tuesday at 09:00 (Australia/Sydney)',
  ],
  [
    { repeat: { frequency: 'weekly', interval: 2, starts: '2027-03-01', at: ['08:00'] } },
    'every 2 weeks, on Monday at 08:00 from Mon 1 Mar 2027 (Australia/Sydney)',
  ],
  [
    { repeat: { frequency: 'daily', interval: 3, starts: '2027-03-01', at: ['08:00'] } },
    'every 3 days at 08:00 from Mon 1 Mar 2027 (Australia/Sydney)',
  ],
  [
    { repeat: { frequency: 'monthly', byMonthDay: [1, -1], at: ['09:00'] } },
    'every month, on day 1 and the last day at 09:00 (Australia/Sydney)',
  ],
  [
    { repeat: { frequency: 'monthly', byMonthDay: [-3], at: ['09:00'] } },
    'every month, on day 3 from the end at 09:00 (Australia/Sydney)',
  ],
  [
    { repeat: { frequency: 'monthly', starts: '2027-01-31', at: ['09:00'] } },
    'every month, on day 31 (skipping shorter months) at 09:00 from Sun 31 Jan 2027 (Australia/Sydney)',
  ],
  [
    { repeat: { frequency: 'monthly', byMonthDay: [31], at: ['09:00'] } },
    'every month, on day 31 (skipping shorter months) at 09:00 (Australia/Sydney)',
  ],
  [
    { repeat: { frequency: 'weekly', starts: '2027-03-10', at: ['08:00'] } },
    'every Wednesday at 08:00 from Wed 10 Mar 2027 (Australia/Sydney)',
  ],
  [
    { repeat: { frequency: 'yearly', starts: '2027-03-14', at: ['08:00'] } },
    'every year, on day 14, in March at 08:00 from Sun 14 Mar 2027 (Australia/Sydney)',
  ],
  [
    { repeat: { frequency: 'daily', interval: 1, starts: '2027-03-01', at: ['08:00'] } },
    'every day at 08:00 from Mon 1 Mar 2027 (Australia/Sydney)',
  ],
  [
    { repeat: { frequency: 'hourly' }, catchUp: 'skip' },
    'every hour (Australia/Sydney), skipping missed times',
  ],
  [
    { repeat: { frequency: 'monthly', byDay: ['mon'], byMonthDay: [1], at: ['09:00'] } },
    'every month, on day 1 but only on Monday at 09:00 (Australia/Sydney)',
  ],
  [
    { repeat: { frequency: 'monthly', byMonthDay: [1, 31], at: ['09:00'] } },
    'every month, on day 1 and day 31 (when it exists) at 09:00 (Australia/Sydney)',
  ],
  [
    { repeat: { frequency: 'monthly', byMonthDay: [30, 31], at: ['09:00'] } },
    'every month, on day 30 (when it exists) and day 31 (when it exists) at 09:00 (Australia/Sydney)',
  ],
  [
    { repeat: { frequency: 'yearly', byMonth: [3, 9], byMonthDay: [15], at: ['08:00'] } },
    'every year, on day 15, in March and September at 08:00 (Australia/Sydney)',
  ],
  [
    { repeat: { frequency: 'weekly', byDay: ['mon'], byMonth: [6], at: ['08:00'] } },
    'every week, on Monday, in June at 08:00 (Australia/Sydney)',
  ],
  [
    { repeat: { frequency: 'daily', byDay: ['mon', 'tue', 'wed', 'thu', 'fri'], at: ['08:00'] } },
    'every weekday at 08:00 (Australia/Sydney)',
  ],
  [
    { repeat: { frequency: 'weekly', byDay: ['mon', 'tue', 'wed', 'thu', 'fri'], at: ['08:00'] } },
    'every weekday at 08:00 (Australia/Sydney)',
  ],
  [
    {
      repeat: {
        frequency: 'weekly',
        interval: 2,
        byDay: ['mon', 'tue', 'wed', 'thu', 'fri'],
        starts: '2027-03-01',
        at: ['08:00'],
      },
    },
    'every 2 weeks, on weekdays at 08:00 from Mon 1 Mar 2027 (Australia/Sydney)',
  ],
  [
    { repeat: { frequency: 'monthly', byDay: ['mon', 'tue', 'wed', 'thu', 'fri'], at: ['08:00'] } },
    'every month, on weekdays at 08:00 (Australia/Sydney)',
  ],
])('it writes the schedule %j as %p', (schedule, words) => {
  expect(formatTiming({ schedule: buildSchedule(schedule) }, 'Australia/Sydney')).toBe(words);
});

test('it names the zone that a schedule carries over the one it is given, as one it always keeps', () => {
  const schedule = buildSchedule({
    repeat: { frequency: 'daily', at: ['09:00'] },
    zone: 'Europe/Lisbon',
  });

  expect(formatTiming({ schedule }, 'Australia/Sydney')).toBe(
    'every day at 09:00 (always Europe/Lisbon)',
  );
});

test('it writes a single time with its date and time in the zone', () => {
  const words = formatTiming({ at: Date.parse('2027-03-09T03:00:00Z') }, 'Australia/Sydney');

  expect(words).toBe('once on Tue 9 Mar 2027 at 14:00 (Australia/Sydney)');
});
