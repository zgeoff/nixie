import type { JsonObject } from '@heynixie/core';
import type { Schedule, Trigger } from '../schedule/types.ts';

// The trigger as plain JSON for an event's open fields, which the event parser reads back.
export function toTriggerJson(trigger: Trigger): JsonObject {
  return 'at' in trigger ? { at: trigger.at } : { schedule: toScheduleJson(trigger.schedule) };
}

function toScheduleJson(schedule: Schedule): JsonObject {
  const common = { zone: schedule.zone, catchUp: schedule.catchUp };

  if ('repeat' in schedule) {
    const hours = schedule.hours === undefined ? {} : { hours: { ...schedule.hours } };

    return { repeat: { ...schedule.repeat }, ...hours, ...common };
  }

  return {
    every: typeof schedule.every === 'string' ? schedule.every : { ...schedule.every },
    ...(schedule.at === undefined ? {} : { at: schedule.at }),
    ...(schedule.on === undefined ? {} : { on: schedule.on }),
    ...(schedule.window === undefined ? {} : { window: { ...schedule.window } }),
    ...(schedule.idleMinutes === undefined ? {} : { idleMinutes: schedule.idleMinutes }),
    ...common,
  };
}
