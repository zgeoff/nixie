import { z } from 'zod';
import { isTimeZone } from '../zone/is-time-zone.ts';
import { WEEKDAYS } from './constants.ts';
import { isLocalDate } from './parse/is-local-date.ts';

const FREQUENCIES = ['minutely', 'hourly', 'daily', 'weekly', 'monthly', 'yearly'] as const;

const clockTime = z
  .string()
  .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/u, 'give a time as HH:MM, 24-hour, such as 09:00');

const weekday = z.enum(WEEKDAYS);

const nthWeekday = z.strictObject({
  day: weekday,
  nth: z
    .int()
    .min(-5)
    .max(5)
    .refine((nth) => nth !== 0, 'set nth to a number from 1 to 5, or from -5 to -1')
    .describe(
      'Which one of the month, or of the year in a yearly repeat with no byMonth: 1 is the first, -1 the last. Leave it out for every one.',
    )
    .exactOptional(),
});

const monthDay = z
  .int()
  .min(-31)
  .max(31)
  .refine((day) => day !== 0, 'set a day from 1 to 31, or from -31 to -1');

const repeat = z.strictObject(
  {
    frequency: z
      .enum(FREQUENCIES, 'set it to minutely, hourly, daily, weekly, monthly or yearly')
      .describe('How often it repeats.'),
    interval: z
      .int()
      .min(1)
      .max(1000)
      .describe('Comes every so many periods, such as 2 for every other week. Needs starts.')
      .exactOptional(),
    byDay: z
      .array(z.union([weekday, nthWeekday]))
      .min(1)
      .describe(
        'The weekdays it comes on, such as "mon", or { "day": "fri", "nth": -1 } for the last Friday of a month.',
      )
      .exactOptional(),
    byMonthDay: z
      .array(monthDay)
      .min(1)
      .describe('The days of the month it comes on. -1 is the last day.')
      .exactOptional(),
    byMonth: z
      .array(z.int().min(1).max(12))
      .min(1)
      .describe('The months it comes in, from 1 to 12.')
      .exactOptional(),
    at: z
      .array(clockTime)
      .min(1)
      .describe(
        'The local times it comes at, such as "09:00". Every frequency but minutely and hourly needs one.',
      )
      .exactOptional(),
    starts: z
      .string()
      .refine((date) => isLocalDate(date), 'set starts to a date, such as 2027-03-01')
      .describe('The local date it counts from, such as "2027-03-01".')
      .exactOptional(),
  },
  {
    error: (issue) =>
      buildUnknownKeyIssue(issue, 'repeat', [
        'frequency',
        'interval',
        'byDay',
        'byMonthDay',
        'byMonth',
        'at',
        'starts',
      ]),
  },
);

// A schedule as an operation or a trigger takes it. Which fields go together is the schedule
// check's job, so this reads each field alone.
export const scheduleSchema = z
  .strictObject(
    {
      repeat,
      hours: z
        .strictObject({ from: clockTime, until: clockTime })
        .describe(
          'The part of the day it may come in, both times included, such as { "from": "09:00", "until": "17:00" } for an hourly repeat. An until earlier than from runs past midnight. Leave it out for any hour.',
        )
        .exactOptional(),
      zone: z
        .string()
        .refine(
          (zone) => zone === 'owner' || isTimeZone(zone),
          'set zone to owner or an IANA zone, such as Australia/Sydney',
        )
        .default('owner')
        .describe(
          "An IANA zone. Leave it out for {{ owner.name }}'s own zone, which follows them when they travel.",
        ),
      catchUp: z
        .enum(['once', 'skip'])
        .default('once')
        .describe(
          'For a time missed while nixie was off: once brings it when it is less than half the interval late, and skip passes over it.',
        ),
    },
    {
      error: (issue) =>
        buildUnknownKeyIssue(issue, 'schedule', ['repeat', 'hours', 'zone', 'catchUp']),
    },
  )
  .describe(
    'A repeat, such as { "repeat": { "frequency": "daily", "at": ["09:00"] } } for every day at 09:00.',
  );

function buildUnknownKeyIssue(
  issue: z.core.$ZodRawIssue,
  name: string,
  known: readonly string[],
): string | undefined {
  return issue.code === 'unrecognized_keys'
    ? `${name} takes ${known.join(', ')}, not ${issue.keys.join(', ')}`
    : undefined;
}
