import type { RepeatSchedule } from '../schedule/types.ts';

// Whether every field is the same, with the defaults filled in.
export function isSameSchedule(one: RepeatSchedule, other: RepeatSchedule): boolean {
  return formatSchedule(one) === formatSchedule(other);
}

// Each field in one order, whatever order the caller wrote them in.
function formatSchedule(schedule: RepeatSchedule): string {
  const repeat = schedule.repeat;

  return JSON.stringify([
    repeat.frequency,
    repeat.interval ?? 1,
    (repeat.byDay ?? []).map((day) =>
      typeof day === 'string' ? [day, null] : [day.day, day.nth ?? null],
    ),
    repeat.byMonthDay ?? null,
    repeat.byMonth ?? null,
    repeat.at ?? null,
    repeat.starts ?? null,
    schedule.hours === undefined ? null : [schedule.hours.from, schedule.hours.until],
    schedule.zone,
    schedule.catchUp,
  ]);
}
