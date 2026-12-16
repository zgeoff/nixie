import type { RepeatSchedule } from '../schedule/types.ts';
import { buildSchedule } from './build-schedule.ts';

// A schedule in the repeat shape from its plain shape, with the defaults the parser fills.
export function buildRepeatSchedule(value: unknown): RepeatSchedule {
  const schedule = buildSchedule(value);

  if (!('repeat' in schedule)) {
    throw new Error('not a schedule in the repeat shape');
  }

  return schedule;
}
