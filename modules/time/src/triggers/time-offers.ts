import { field } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { parseTiming } from '@heynixie/timers';
import type { Schedule } from '@heynixie/timers';
import { z } from 'zod';
import { formatCame } from './format-came.ts';

const SCHEDULE_DESCRIPTION =
  'A repeat, such as { "repeat": { "frequency": "daily", "at": ["09:00"] } }. ' +
  'frequency is minutely, hourly, daily, weekly, monthly or yearly; at lists local ' +
  'times; byDay lists weekdays such as "mon"; interval skips periods. hours limits an ' +
  'hourly repeat to part of the day, such as { "from": "09:00", "until": "17:00" }. ' +
  'zone is an IANA zone, or owner (the default). catchUp is once (the default) or ' +
  'skip, for times missed while the assistant was off. Times come at least 5 minutes apart.';

export const atMatch = z.strictObject({ at: field.time().describe('When it comes.') });

export const repeatsMatch = z.strictObject({
  schedule: z
    .unknown()
    .meta({ type: 'object' })
    .describe(SCHEDULE_DESCRIPTION)
    .transform((given, context): Schedule => {
      const parsed = parseTiming({ schedule: given });

      if (parsed.kind === 'valid' && 'schedule' in parsed.input) {
        return parsed.input.schedule;
      }

      context.addIssue({
        code: 'custom',
        message: parsed.kind === 'invalid' ? parsed.issue : 'give a schedule',
      });

      return z.NEVER;
    }),
});

export const came = threads.messages.type({
  value: z.object({
    dueAtMs: field.time(),

    // It came more than a minute after it was due, such as when nixie was off.
    isLate: z.boolean(),

    // How many earlier times of the schedule went by unheard.
    missed: z.int().nonnegative(),
  }),
  formatWords: formatCame,
});

export const TIME_OFFERS = {
  at: {
    description: 'One time comes, such as 09:00 on a day you name.',
    match: atMatch,
    whileRunning: 'count',
    comesOnce: true,
    message: came,
  },
  repeats: {
    description: 'A time comes again and again, such as 09:00 each weekday.',
    match: repeatsMatch,
    whileRunning: 'skip',
    message: came,
  },
} as const;
