import type { JsonObject } from '@heynixie/kernel';
import type { JobSchedule, JobTiming } from '../types.ts';

// The timing as plain JSON for an event's open fields, which the event parser reads back.
export function toTimingJSON(timing: JobTiming): JsonObject {
  return 'at' in timing ? { at: timing.at } : { schedule: toScheduleJSON(timing.schedule) };
}

function toScheduleJSON(schedule: JobSchedule): JsonObject {
  const hours = schedule.hours === undefined ? {} : { hours: { ...schedule.hours } };
  const idle = schedule.idleMinutes === undefined ? {} : { idleMinutes: schedule.idleMinutes };

  return {
    repeat: { ...schedule.repeat },
    ...hours,
    ...idle,
    zone: schedule.zone,
    catchUp: schedule.catchUp,
  };
}
