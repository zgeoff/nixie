import { isRecord } from '@zgeoff/std';
import type { Parsed } from '../../types.ts';
import type { Schedule, Trigger } from '../types.ts';
import { parseRepeatSchedule } from './parse-repeat-schedule.ts';
import { toInvalid } from './to-invalid.ts';

const OFFSET_DATE_TIME =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/u;

// Fills zone with owner and catchUp with once.
export function parseTrigger(value: unknown): Parsed<Trigger> {
  if (!isRecord(value) || Object.keys(value).length !== 1) {
    return toInvalid('give a trigger exactly one of at or schedule');
  }

  if (Object.hasOwn(value, 'at')) {
    const at = value['at'];

    if (typeof at !== 'string' || !OFFSET_DATE_TIME.test(at) || Number.isNaN(Date.parse(at))) {
      return toInvalid(
        'set at to a date and time with its offset, such as 2027-03-09T14:00:00+11:00',
      );
    }

    return { kind: 'valid', input: { at } };
  }

  const schedule = parseSchedule(value['schedule']);

  return schedule.kind === 'valid'
    ? { kind: 'valid', input: { schedule: schedule.input } }
    : schedule;
}

function parseSchedule(value: unknown): Parsed<Schedule> {
  if (!isRecord(value)) {
    return toInvalid('give a trigger exactly one of at or schedule, as an object');
  }

  return Object.hasOwn(value, 'repeat')
    ? parseRepeatSchedule(value)
    : toInvalid('set schedule.repeat, such as { frequency: "daily", at: ["09:00"] }');
}
