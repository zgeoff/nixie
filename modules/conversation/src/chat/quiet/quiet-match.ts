import { z } from 'zod';

const CLOCK_TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/u;

export const quietMatch = z.strictObject({
  from: z
    .string()
    .regex(CLOCK_TIME, 'set from to a 24-hour time such as 01:00')
    .describe('When the window opens, as a local time such as 01:00.'),
  to: z
    .string()
    .regex(CLOCK_TIME, 'set to to a 24-hour time such as 05:00')
    .describe(
      'When the window closes, such as 05:00. A time at or before from is on the next day.',
    ),
  quietMinutes: z
    .int()
    .min(1)
    .max(720)
    .describe(
      'How many minutes must pass with nothing written by {{ owner.name }} in any thread, from 1 to 720.',
    ),
  byDay: z
    .array(z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']))
    .min(1)
    .exactOptional()
    .describe('The weekdays the window opens on, such as ["sun"]. Leave it out for every day.'),
});

export type QuietMatch = z.infer<typeof quietMatch>;
