import { z } from 'zod';
import { isTimeZone } from './is-time-zone';

const clockTimeSchema = z
  .string()
  .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/u, 'a time is HH:MM, 24-hour');

const weekdaySchema = z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);

const zoneSchema = z
  .string()
  .refine((zone) => zone === 'owner' || isTimeZone(zone), 'a zone is owner or an IANA zone')
  .default('owner');

const hoursSchema = z.strictObject({
  from: clockTimeSchema.describe(
    'The first time of day it may fire, HH:MM 24-hour, such as 09:00.',
  ),
  until: clockTimeSchema.describe(
    'The last time of day it may fire, HH:MM 24-hour, such as 17:00. A time before from runs ' +
      'past midnight.',
  ),
});

const byDaySchema = z.union([
  weekdaySchema,
  z.strictObject({
    day: weekdaySchema.describe('The weekday, such as fri.'),
    nth: z
      .int()
      .min(-5)
      .max(5)
      .refine((nth) => nth !== 0, 'nth counts from 1, or from -1 for the last')
      .optional()
      .describe(
        'Which one of the month or year, from 1, or -1 for the last, such as -1. Leave it out ' +
          'for every one.',
      ),
  }),
]);

// The repeat of a schedule, shaped after the recurrence rule of RFC 5545. A rule that mixes fields
// that never go together is no schema error: the schedule checker refuses it with a code, a field
// path and a sentence that says how to fix it.
const repeatSchema = z
  .strictObject({
    frequency: z
      .enum(['minutely', 'hourly', 'daily', 'weekly', 'monthly', 'yearly'])
      .describe(
        'How often it fires. minutely and hourly count elapsed time, and the others count days.',
      ),
    interval: z
      .int()
      .min(1)
      .max(1000)
      .optional()
      .describe(
        'Every nth frequency, such as 2 with weekly for every 2 weeks. Leave it out for 1.',
      ),
    byDay: z
      .array(byDaySchema)
      .min(1)
      .optional()
      .describe(
        'The weekdays it fires on, such as ["mon","fri"], or, for monthly or yearly only, ' +
          '[{"day":"fri","nth":-1}] for the last Friday. Leave it out for the weekday of ' +
          'starts on a weekly schedule, and the rule under byMonthDay otherwise.',
      ),
    byMonthDay: z
      .array(
        z
          .int()
          .min(-31)
          .max(31)
          .refine((day) => day !== 0, 'a day of the month is 1 to 31, or -1 for the last'),
      )
      .min(1)
      .optional()
      .describe(
        'The days of the month it fires on, 1 to 31, or -1 for the last day, such as [1, 15]. ' +
          'A weekly schedule takes none. When byDay is left out too, a monthly or yearly ' +
          'schedule fires on the day of the month of starts, and a shorter one on any day.',
      ),
    byMonth: z
      .array(z.int().min(1).max(12))
      .min(1)
      .optional()
      .describe(
        'The months it fires in, 1 to 12, such as [3, 9]. Leave it out for every month, ' +
          'except a yearly schedule with no day, which fires in the month of starts.',
      ),
    at: z
      .array(clockTimeSchema)
      .min(1)
      .optional()
      .describe(
        'The times of day it fires, HH:MM 24-hour, such as ["09:00"]. Daily and longer ' +
          'frequencies need it, and minutely and hourly take none.',
      ),
    starts: z.iso
      .date()
      .optional()
      .describe(
        'The date it counts from, YYYY-MM-DD, such as 2026-11-23. Give it for an interval above ' +
          '1, and for a weekly, monthly or yearly schedule that names no day. Leave it out ' +
          'otherwise, for the day it is set.',
      ),
  })
  .describe(
    'When it repeats, such as {"frequency":"weekly","byDay":["mon"],"at":["09:00"]} for ' +
      'Mondays at 9.',
  );

export const repeatScheduleSchema = z
  .strictObject({
    repeat: repeatSchema,
    hours: hoursSchema
      .optional()
      .describe(
        'The hours of the day it may fire in, both ends included, such as ' +
          '{"from":"09:00","until":"17:00"} with an hourly repeat. Leave it out for any hour.',
      ),
    zone: zoneSchema.describe(
      "The time zone it fires in: owner for the home zone in nixie's settings, or an IANA " +
        'zone, such as Europe/London. Leave it out for owner.',
    ),
    catchUp: z
      .enum(['once', 'skip'])
      .default('once')
      .describe(
        'What happens to a fire that nixie missed by more than a minute, such as while it ' +
          'was down: once to fire late, if no more than half a repeat late, or skip to drop ' +
          'it. A fire inside its hours window still fires. Leave it out for once.',
      ),
  })
  .describe('A repeating schedule.');

const minutesSchema = z.strictObject({
  minutes: z.int().min(5).max(1440),
});

// The schedule of every record written before the repeat shape. Stored records and a definition
// repo's task.yaml still hold it, and each stays readable forever.
const legacyScheduleSchema = z
  .strictObject({
    every: z.union([z.enum(['day', 'week', 'hour']), minutesSchema]),
    at: clockTimeSchema.optional(),
    on: weekdaySchema.optional(),
    window: hoursSchema.optional(),
    idleMinutes: z.int().min(1).max(720).optional(),
    zone: zoneSchema,
    catchUp: z.enum(['once', 'skip']).default('once'),
  })
  .superRefine((schedule, context) => {
    const isCalendar = schedule.every === 'day' || schedule.every === 'week';

    if (isCalendar && schedule.at === undefined && schedule.window === undefined) {
      context.addIssue({ code: 'custom', message: 'day and week need at or window' });
    }

    if (isCalendar && schedule.at !== undefined && schedule.window !== undefined) {
      context.addIssue({ code: 'custom', message: 'at and window never come together' });
    }

    if (!isCalendar && schedule.at !== undefined) {
      context.addIssue({ code: 'custom', message: 'hour and minutes schedules take no at' });
    }

    if (!isCalendar && schedule.window !== undefined) {
      context.addIssue({ code: 'custom', message: 'hour and minutes schedules take no window' });
    }

    if (schedule.every === 'week' && schedule.on === undefined) {
      context.addIssue({ code: 'custom', message: 'a week schedule needs on' });
    }

    if (schedule.every !== 'week' && schedule.on !== undefined) {
      context.addIssue({ code: 'custom', message: 'only a week schedule takes on' });
    }

    if (schedule.idleMinutes !== undefined && schedule.window === undefined) {
      context.addIssue({ code: 'custom', message: 'idleMinutes needs window' });
    }
  });

export const scheduleSchema = z.union([repeatScheduleSchema, legacyScheduleSchema]);

export type Repeat = z.output<typeof repeatSchema>;

export type Hours = z.output<typeof hoursSchema>;

export type RepeatSchedule = z.output<typeof repeatScheduleSchema>;

export type LegacySchedule = z.output<typeof legacyScheduleSchema>;

export type Schedule = z.output<typeof scheduleSchema>;
