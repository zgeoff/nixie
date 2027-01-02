import { WEEKDAYS } from './constants.ts';
import type { RepeatDraft, RepeatSchedule } from './types.ts';

// What the form shows of a saved repeat.
export function toRepeatDraft(schedule: RepeatSchedule): RepeatDraft {
  const repeat = schedule.repeat;
  const named = (repeat.byDay ?? []).map((day) => (typeof day === 'string' ? day : day.day));

  // A weekly repeat with no days comes on the weekday of its start date.
  const startsOn =
    named.length === 0 && repeat.frequency === 'weekly' && repeat.starts !== undefined
      ? WEEKDAYS[(new Date(`${repeat.starts}T00:00:00Z`).getUTCDay() + 6) % 7]?.value
      : undefined;

  return {
    frequency: repeat.frequency,
    interval: String(repeat.interval ?? 1),
    days: WEEKDAYS.filter((day) => day.value === startsOn || named.includes(day.value))
      .map((day) => day.value)
      .join(','),
    times: (repeat.at ?? []).join(', '),
    starts: repeat.starts ?? '',
  };
}
