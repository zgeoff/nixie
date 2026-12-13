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
  from: clockTimeSchema.describe('First allowed time, HH:MM (24-hour).'),
  until: clockTimeSchema.describe('Last allowed time, HH:MM. Earlier than from spans midnight.'),
});

const byDaySchema = z.union([
  weekdaySchema,
  z.strictObject({
    day: weekdaySchema.describe('The weekday.'),
    nth: z
      .int()
      .min(-5)
      .max(5)
      .refine((nth) => nth !== 0, 'nth counts from 1, or from -1 for the last')
      .optional()
      .describe(
        'Occurrence in the month or year, counting from 1 or backwards from -1. Omit for all.',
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
      .describe('Minutes and hours count elapsed time. Longer periods count calendar days.'),
    interval: z
      .int()
      .min(1)
      .max(1000)
      .optional()
      .describe('Repeat every N periods. Defaults to 1.'),
    byDay: z
      .array(byDaySchema)
      .min(1)
      .optional()
      .describe(
        'Weekdays. Only monthly or yearly can specify nth. Weekly defaults to the weekday of starts. Otherwise see byMonthDay.',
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
        'Month days counting from 1 or backwards from -1. Omit for weekly. With neither day field, monthly and yearly use the day of starts, shorter periods allow any day.',
      ),
    byMonth: z
      .array(z.int().min(1).max(12))
      .min(1)
      .optional()
      .describe(
        'Months (1–12). Defaults to all, except yearly without a day uses the month of starts.',
      ),
    at: z
      .array(clockTimeSchema)
      .min(1)
      .optional()
      .describe('Times in HH:MM (24-hour). Required for daily or longer, otherwise omit.'),
    starts: z.iso
      .date()
      .optional()
      .describe(
        'Count from YYYY-MM-DD. Required for intervals above 1 or weekly, monthly or yearly without a day. Defaults to today.',
      ),
  })
  .describe('When to repeat.');

export const repeatScheduleSchema = z
  .strictObject({
    repeat: repeatSchema,
    hours: hoursSchema.optional().describe('Allowed hours, inclusive. Omit for any hour.'),
    zone: zoneSchema.describe('IANA time zone or owner for the home zone (default).'),
    catchUp: z
      .enum(['once', 'skip'])
      .default('once')
      .describe(
        'Over a minute late, once (default) fires up to half a period late and skip drops it. Within the hours window it still fires.',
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
