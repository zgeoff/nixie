import { toFilledSchedule } from './to-filled-schedule.ts';
import type { RepeatSchedule } from './types.ts';

// One text for every way to write the same schedule: each default filled in, and each field in one
// order. Whatever decides that two schedules are the same compares this text, so no two answers differ.
export function formatSchedule(schedule: RepeatSchedule): string {
  const repeat = toFilledSchedule(schedule, '').repeat;

  return JSON.stringify([
    repeat.frequency,
    repeat.interval ?? 1,
    (repeat.byDay ?? [])
      .map((day) => (typeof day === 'string' ? [day, null] : [day.day, day.nth ?? null]))
      .toSorted((left, right) => {
        const leftKey = left.join(',');
        const rightKey = right.join(',');

        if (leftKey === rightKey) {
          return 0;
        }

        return leftKey < rightKey ? -1 : 1;
      }),
    repeat.byMonthDay?.toSorted((left, right) => left - right) ?? null,
    repeat.byMonth?.toSorted((left, right) => left - right) ?? null,
    repeat.at ?? null,
    repeat.starts ?? null,
    schedule.hours === undefined ? null : [schedule.hours.from, schedule.hours.until],
    schedule.zone,
    schedule.catchUp,
  ]);
}
