import { formatSchedule } from '../schedule/format-schedule.ts';
import type { RepeatSchedule } from '../schedule/types.ts';

// Whether every field is the same, with the defaults filled in.
export function isSameSchedule(one: RepeatSchedule, other: RepeatSchedule): boolean {
  return formatSchedule(one) === formatSchedule(other);
}
