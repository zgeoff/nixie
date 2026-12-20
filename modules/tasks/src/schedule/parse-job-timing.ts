import { parseTiming } from '@heynixie/timers';
import { z } from 'zod';
import type { JobTiming, Parsed } from '../types.ts';

const JOB_SCHEDULE_KEYS: ReadonlySet<string> = new Set([
  'repeat',
  'hours',
  'idleMinutes',
  'zone',
  'catchUp',
]);

// The timing parser, with the quiet minutes a job's schedule may add. Fills zone with owner and
// catchUp with once.
export function parseJobTiming(value: unknown): Parsed<JobTiming> {
  const schedule = pickRepeatSchedule(value);

  if (schedule === null) {
    return parseTiming(value);
  }

  const unknown = Object.keys(schedule).find((key) => !JOB_SCHEDULE_KEYS.has(key));

  if (unknown !== undefined) {
    return {
      kind: 'invalid',
      issue: `schedule takes repeat, hours, idleMinutes, zone and catchUp, not ${unknown}`,
    };
  }

  const { idleMinutes, ...timerSchedule } = schedule;

  if (idleMinutes !== undefined && !isQuietMinutes(idleMinutes)) {
    return { kind: 'invalid', issue: 'set idleMinutes to a whole number from 1 to 720' };
  }

  const parsed = parseTiming({ schedule: timerSchedule });

  if (parsed.kind === 'invalid' || !('schedule' in parsed.input) || idleMinutes === undefined) {
    return parsed;
  }

  const parsedSchedule = parsed.input.schedule;
  const hours = parsedSchedule.hours;
  const optionalHours = hours === undefined ? {} : { hours };

  return {
    kind: 'valid',
    input: {
      schedule: {
        repeat: parsedSchedule.repeat,
        ...optionalHours,
        idleMinutes,
        zone: parsedSchedule.zone,
        catchUp: parsedSchedule.catchUp,
      },
    },
  };
}

const plainObject = z.record(z.string(), z.unknown());

// The schedule of a value shaped as { schedule: { repeat, … } }, or null for any other value, which
// the timing parser reads alone.
function pickRepeatSchedule(value: unknown): Readonly<Record<string, unknown>> | null {
  const outer = plainObject.safeParse(value);

  if (!outer.success || Object.keys(outer.data).length !== 1) {
    return null;
  }

  const schedule = plainObject.safeParse(outer.data['schedule']);

  return schedule.success && Object.hasOwn(schedule.data, 'repeat') ? schedule.data : null;
}

function isQuietMinutes(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 720;
}
