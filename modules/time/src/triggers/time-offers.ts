import { field } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { scheduleSchema } from '@heynixie/timers';
import { z } from 'zod';
import { formatCame } from './format-came.ts';

export const atMatch = z.strictObject({ at: field.time().describe('When it comes.') });

export const repeatsMatch = z.strictObject({
  schedule: scheduleSchema.describe(
    'A repeat, such as { "repeat": { "frequency": "daily", "at": ["09:00"] } } for every day at ' +
      '09:00. Times come at least 5 minutes apart.',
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
    whileRunning: 'count',
    comesOnce: true,
    message: came,
  },
  repeats: {
    description: 'A time comes again and again, such as 09:00 each weekday.',
    match: repeatsMatch.overwrite(toOrderedMatch),
    whileRunning: 'wait',
    message: came,
  },
} as const;

function toOrderedMatch(match: z.infer<typeof repeatsMatch>): z.infer<typeof repeatsMatch> {
  const repeat = match.schedule.repeat;

  const days = repeat.byDay?.map((day) =>
    typeof day === 'string' || day.nth !== undefined ? day : day.day,
  );

  return {
    schedule: {
      ...match.schedule,
      repeat: {
        ...repeat,
        interval: repeat.interval ?? 1,
        ...(days === undefined ? {} : { byDay: days.toSorted(compareDays) }),
        ...(repeat.byMonthDay === undefined
          ? {}
          : { byMonthDay: repeat.byMonthDay.toSorted((left, right) => left - right) }),
        ...(repeat.byMonth === undefined
          ? {}
          : { byMonth: repeat.byMonth.toSorted((left, right) => left - right) }),
        ...(repeat.at === undefined ? {} : { at: [...new Set(repeat.at)].toSorted() }),
      },
    },
  };
}

type Day = NonNullable<z.infer<typeof repeatsMatch>['schedule']['repeat']['byDay']>[number];

function compareDays(left: Day, right: Day): number {
  const weekdays = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const first = typeof left === 'string' ? { day: left } : left;
  const second = typeof right === 'string' ? { day: right } : right;

  return (
    weekdays.indexOf(first.day) - weekdays.indexOf(second.day) ||
    (first.nth ?? 0) - (second.nth ?? 0)
  );
}
