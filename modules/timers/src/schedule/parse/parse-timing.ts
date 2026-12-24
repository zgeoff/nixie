import { isRecord } from '@zgeoff/std';
import { scheduleSchema } from '../schedule-schema.ts';
import type { Parsed, Timing } from '../types.ts';

const OFFSET_DATE_TIME =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/u;

// Fills zone with owner and catchUp with once.
export function parseTiming(value: unknown): Parsed<Timing> {
  if (!isRecord(value) || Object.keys(value).length !== 1) {
    return toInvalid('give exactly one of at or schedule');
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

  if (!isRecord(value['schedule'])) {
    return toInvalid('give exactly one of at or schedule, as an object');
  }

  const schedule = scheduleSchema.safeParse(value['schedule']);

  return schedule.success
    ? { kind: 'valid', input: { schedule: schedule.data } }
    : toInvalid(schedule.error.issues[0]?.message ?? 'schedule can not be read');
}

function toInvalid(issue: string): Parsed<Timing> {
  return { kind: 'invalid', issue };
}
