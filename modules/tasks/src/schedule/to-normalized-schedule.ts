import type { NormalizedSchedule, Schedule } from './types.ts';

// Both shapes of a stored schedule become the repeat shape: day and at to daily, week and on to
// weekly, hour to hourly, minutes to minutely, and window to hours.
export function toNormalizedSchedule(schedule: Schedule): NormalizedSchedule {
  if ('repeat' in schedule) {
    return {
      repeat: schedule.repeat,
      hours: schedule.hours ?? null,
      zone: schedule.zone,
      catchUp: schedule.catchUp,
      legacy: null,
    };
  }

  const base = { zone: schedule.zone, catchUp: schedule.catchUp };
  const window = schedule.window ?? null;
  const at = window?.from ?? schedule.at;

  const legacy = {
    isEpochAnchored: typeof schedule.every === 'object',
    isOncePerWindow: window !== null,
    idleMinutes: schedule.idleMinutes ?? null,
  };

  if (typeof schedule.every === 'object') {
    return {
      ...base,
      repeat: { frequency: 'minutely', interval: schedule.every.minutes },
      hours: null,
      legacy,
    };
  }

  if (schedule.every === 'hour') {
    return { ...base, repeat: { frequency: 'hourly' }, hours: null, legacy };
  }

  const times = at === undefined ? {} : { at: [at] };

  return {
    ...base,
    repeat:
      schedule.every === 'week'
        ? { frequency: 'weekly', byDay: schedule.on === undefined ? [] : [schedule.on], ...times }
        : { frequency: 'daily', ...times },
    hours: window,
    legacy,
  };
}
