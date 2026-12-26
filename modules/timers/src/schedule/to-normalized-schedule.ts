import type { NormalizedSchedule, Schedule } from './types.ts';

// A stored schedule with its defaults filled in.
export function toNormalizedSchedule(schedule: Schedule): NormalizedSchedule {
  return {
    repeat: schedule.repeat,
    hours: schedule.hours ?? null,
    zone: schedule.zone,
    catchUp: schedule.catchUp,
  };
}
