import { isOneOf, isRecord } from '@zgeoff/std';
import type { Parsed } from '../../types.ts';
import { WEEKDAYS } from '../constants.ts';
import type { ByDay, Repeat, RepeatSchedule } from '../types.ts';
import { findUnknownKey } from './find-unknown-key.ts';
import { isIntegerIn } from './is-integer-in.ts';
import { isLocalDate } from './is-local-date.ts';
import { parseClockTime } from './parse-clock-time.ts';
import { parseList } from './parse-list.ts';
import { parseOptionalHours } from './parse-optional-hours.ts';
import { parseZoneAndCatchUp } from './parse-zone-and-catch-up.ts';
import { toInvalid } from './to-invalid.ts';

const REPEAT_SCHEDULE_KEYS = ['repeat', 'hours', 'idleMinutes', 'zone', 'catchUp'] as const;

// Which fields go together is the schedule check's job, so this reads each field alone.
export function parseRepeatSchedule(
  value: Readonly<Record<string, unknown>>,
): Parsed<RepeatSchedule> {
  const unknown = findUnknownKey(value, REPEAT_SCHEDULE_KEYS);

  if (unknown !== null) {
    return toInvalid(`schedule takes repeat, hours, idleMinutes, zone and catchUp, not ${unknown}`);
  }

  const idleMinutes = value['idleMinutes'];

  if (idleMinutes !== undefined && !isIntegerIn(idleMinutes, 1, 720)) {
    return toInvalid('set idleMinutes to a whole number from 1 to 720');
  }

  const repeat = parseRepeat(value['repeat']);
  const hours = parseOptionalHours(value['hours'], 'hours');
  const common = parseZoneAndCatchUp(value);

  if (repeat.kind === 'invalid') {
    return repeat;
  }

  if (hours.kind === 'invalid') {
    return hours;
  }

  if (common.kind === 'invalid') {
    return common;
  }

  const optionalHours = hours.input === undefined ? {} : { hours: hours.input };
  const optionalIdle = idleMinutes === undefined ? {} : { idleMinutes };

  return {
    kind: 'valid',
    input: { repeat: repeat.input, ...optionalHours, ...optionalIdle, ...common.input },
  };
}

const REPEAT_KEYS = [
  'frequency',
  'interval',
  'byDay',
  'byMonthDay',
  'byMonth',
  'at',
  'starts',
] as const;

const FREQUENCIES = ['minutely', 'hourly', 'daily', 'weekly', 'monthly', 'yearly'] as const;

function parseRepeat(value: unknown): Parsed<Repeat> {
  if (!isRecord(value)) {
    return toInvalid('set repeat to an object with frequency');
  }

  const unknown = findUnknownKey(value, REPEAT_KEYS);

  if (unknown !== null) {
    return toInvalid(`repeat takes ${REPEAT_KEYS.join(', ')}, not ${unknown}`);
  }

  const frequency = value['frequency'];

  if (typeof frequency !== 'string' || !isOneOf(frequency, FREQUENCIES)) {
    return toInvalid(`set repeat.frequency to one of ${FREQUENCIES.join(', ')}`);
  }

  const fields = parseRepeatFields(value);

  return fields.kind === 'valid'
    ? { kind: 'valid', input: { frequency, ...fields.input } }
    : fields;
}

function parseRepeatFields(
  value: Readonly<Record<string, unknown>>,
): Parsed<Omit<Repeat, 'frequency'>> {
  const interval = value['interval'];
  const starts = value['starts'];

  if (interval !== undefined && !isIntegerIn(interval, 1, 1000)) {
    return toInvalid('set repeat.interval to a whole number from 1 to 1000');
  }

  if (starts !== undefined && !isLocalDate(starts)) {
    return toInvalid('set repeat.starts to a date, YYYY-MM-DD');
  }

  const byDay = parseList(value['byDay'], 'repeat.byDay', parseByDay);
  const byMonthDay = parseList(value['byMonthDay'], 'repeat.byMonthDay', parseMonthDay);
  const byMonth = parseList(value['byMonth'], 'repeat.byMonth', parseMonth);
  const at = parseList(value['at'], 'repeat.at', parseClockTime);

  if (byDay.kind === 'invalid') {
    return byDay;
  }

  if (byMonthDay.kind === 'invalid') {
    return byMonthDay;
  }

  if (byMonth.kind === 'invalid') {
    return byMonth;
  }

  if (at.kind === 'invalid') {
    return at;
  }

  return {
    kind: 'valid',
    input: {
      ...(interval === undefined ? {} : { interval }),
      ...(byDay.input === undefined ? {} : { byDay: byDay.input }),
      ...(byMonthDay.input === undefined ? {} : { byMonthDay: byMonthDay.input }),
      ...(byMonth.input === undefined ? {} : { byMonth: byMonth.input }),
      ...(at.input === undefined ? {} : { at: at.input }),
      ...(starts === undefined ? {} : { starts }),
    },
  };
}

const NTH_KEYS = ['day', 'nth'] as const;

function parseByDay(value: unknown): ByDay | null {
  if (typeof value === 'string') {
    return isOneOf(value, WEEKDAYS) ? value : null;
  }

  if (!isRecord(value) || findUnknownKey(value, NTH_KEYS) !== null) {
    return null;
  }

  const day = value['day'];
  const nth = value['nth'];

  if (typeof day !== 'string' || !isOneOf(day, WEEKDAYS)) {
    return null;
  }

  if (nth === undefined) {
    return { day };
  }

  return isIntegerIn(nth, -5, 5) && nth !== 0 ? { day, nth } : null;
}

function parseMonthDay(value: unknown): number | null {
  return isIntegerIn(value, -31, 31) && value !== 0 ? value : null;
}

function parseMonth(value: unknown): number | null {
  return isIntegerIn(value, 1, 12) ? value : null;
}
