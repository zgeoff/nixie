import type { Parsed } from '@heynixie/core';
import { isOneOf, isRecord } from '@zgeoff/std';
import { WEEKDAYS } from '../constants.ts';
import type { LegacySchedule } from '../types.ts';
import { findUnknownKey } from './find-unknown-key.ts';
import { isIntegerIn } from './is-integer-in.ts';
import { parseClockTime } from './parse-clock-time.ts';
import { parseOptionalHours } from './parse-optional-hours.ts';
import { parseZoneAndCatchUp } from './parse-zone-and-catch-up.ts';
import { toInvalid } from './to-invalid.ts';

const LEGACY_KEYS = ['every', 'at', 'on', 'window', 'idleMinutes', 'zone', 'catchUp'] as const;

// The v1 shape, with its rules that span fields, so an import keeps each v1 schedule as it was.
export function parseLegacySchedule(
  value: Readonly<Record<string, unknown>>,
): Parsed<LegacySchedule> {
  const unknown = findUnknownKey(value, LEGACY_KEYS);

  if (unknown !== null) {
    return toInvalid(`schedule takes repeat, hours, zone and catchUp, not ${unknown}`);
  }

  const every = parseEvery(value['every']);
  const at = value['at'];
  const on = value['on'];
  const window = parseOptionalHours(value['window'], 'window');
  const idleMinutes = value['idleMinutes'];
  const common = parseZoneAndCatchUp(value);

  if (every.kind === 'invalid') {
    return every;
  }

  if (at !== undefined && parseClockTime(at) === null) {
    return toInvalid('set at to a time, HH:MM, 24-hour');
  }

  if (on !== undefined && (typeof on !== 'string' || !isOneOf(on, WEEKDAYS))) {
    return toInvalid(`set on to one of ${WEEKDAYS.join(', ')}`);
  }

  if (window.kind === 'invalid') {
    return window;
  }

  if (idleMinutes !== undefined && !isIntegerIn(idleMinutes, 1, 720)) {
    return toInvalid('set idleMinutes to a whole number from 1 to 720');
  }

  if (common.kind === 'invalid') {
    return common;
  }

  const schedule: LegacySchedule = {
    every: every.input,
    ...(typeof at === 'string' ? { at } : {}),
    ...(on === undefined ? {} : { on }),
    ...(window.input === undefined ? {} : { window: window.input }),
    ...(idleMinutes === undefined ? {} : { idleMinutes }),
    ...common.input,
  };

  const issue = findLegacyIssue(schedule);

  return issue === null ? { kind: 'valid', input: schedule } : toInvalid(issue);
}

const LEGACY_EVERY = ['day', 'week', 'hour'] as const;

function parseEvery(value: unknown): Parsed<LegacySchedule['every']> {
  if (typeof value === 'string' && isOneOf(value, LEGACY_EVERY)) {
    return { kind: 'valid', input: value };
  }

  const minutes = isRecord(value) && Object.keys(value).length === 1 ? value['minutes'] : null;

  return isIntegerIn(minutes, 5, 1440)
    ? { kind: 'valid', input: { minutes } }
    : toInvalid('set every to day, week, hour or { minutes } from 5 to 1440');
}

function findLegacyIssue(schedule: LegacySchedule): string | null {
  const isCalendar = schedule.every === 'day' || schedule.every === 'week';
  const hasAt = schedule.at !== undefined;
  const hasWindow = schedule.window !== undefined;

  const issues: readonly (readonly [boolean, string])[] = [
    [isCalendar && !hasAt && !hasWindow, 'day and week need at or window'],
    [isCalendar && hasAt && hasWindow, 'at and window never come together'],
    [!isCalendar && hasAt, 'hour and minutes schedules take no at'],
    [!isCalendar && hasWindow, 'hour and minutes schedules take no window'],
    [schedule.every === 'week' && schedule.on === undefined, 'a week schedule needs on'],
    [schedule.every !== 'week' && schedule.on !== undefined, 'only a week schedule takes on'],
    [schedule.idleMinutes !== undefined && !hasWindow, 'idleMinutes needs window'],
  ];

  return issues.find(([isBroken]) => isBroken)?.[1] ?? null;
}
