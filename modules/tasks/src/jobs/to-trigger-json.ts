import type { JsonObject } from '@heynixie/kernel';
import type { Schedule, Trigger } from '@heynixie/scheduling';

// The trigger as plain JSON for an event's open fields, which the event parser reads back.
export function toTriggerJson(trigger: Trigger): JsonObject {
  return 'at' in trigger ? { at: trigger.at } : { schedule: toScheduleJson(trigger.schedule) };
}

function toScheduleJson(schedule: Schedule): JsonObject {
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
