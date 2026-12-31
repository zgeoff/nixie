import { field } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { scheduleSchema } from '@heynixie/timers';
import { z } from 'zod';
import { formatCame } from './format-came.ts';

export const atMatch = z.strictObject({ at: field.time().describe('When it comes.') });

export const repeatsMatch = z.strictObject({
  schedule: scheduleSchema.describe(
    'A repeat, such as { "repeat": { "frequency": "daily", "at": ["09:00"] } } for every day at ' +
      '09:00.',
  ),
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
    comesOnce: true,
    hasDefaultWindow: false,
    message: came,
  },
  repeats: {
    description: 'A time comes again and again, such as 09:00 each weekday.',
    match: repeatsMatch,
    hasDefaultWindow: false,
    message: came,
  },
} as const;
