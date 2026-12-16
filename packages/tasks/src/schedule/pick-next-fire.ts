import { buildLocalInstant } from '../zone/build-local-instant.ts';
import { buildZoneOffsetMs } from '../zone/build-zone-offset-ms.ts';
import { buildZoneParts } from '../zone/build-zone-parts.ts';
import type { LocalDate, ZoneParts } from '../zone/types.ts';
import { addDays } from './add-days.ts';
import { buildInstantKey } from './build-instant-key.ts';
import { buildSlotKey } from './build-slot-key.ts';
import { getWeekday } from './get-weekday.ts';
import { isWithinHours } from './is-within-hours.ts';
import { pickNextWallTime } from './pick-next-wall-time.ts';
import { toMinuteOfDay } from './to-minute-of-day.ts';
import { toNormalizedSchedule } from './to-normalized-schedule.ts';
import type { Hours, NextFire, NormalizedSchedule, Repeat, Trigger } from './types.ts';

// The first slot of the trigger strictly after the watermark, or null when none is left. Pure, over
// the runtime's zone data. The zone is an IANA zone: the caller has resolved owner.
export function pickNextFire(
  jobID: string,
  trigger: Trigger,
  afterMs: number,
  zone: string,
): NextFire | null {
  if ('at' in trigger) {
    const scheduledFor = Date.parse(trigger.at);

    return { scheduledFor, until: null, dedupeKey: buildInstantKey(jobID, scheduledFor) };
  }

  return pickScheduleFire(jobID, toNormalizedSchedule(trigger.schedule), afterMs, zone);
}

export function pickScheduleFire(
  jobID: string,
  schedule: NormalizedSchedule,
  afterMs: number,
  zone: string,
): NextFire | null {
  const frequency = schedule.repeat.frequency;

  return frequency === 'minutely' || frequency === 'hourly'
    ? pickElapsedFire(jobID, schedule, afterMs, zone)
    : pickCalendarFire(jobID, schedule, afterMs, zone);
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

// A bound on the search, for a rule that the hours or the days rule out for good.
const MAX_SEARCH_STEPS = 10_000;

// A fire of a calendar frequency: a local date and time, which the zone maps onto its clock.
function pickCalendarFire(
  jobID: string,
  schedule: NormalizedSchedule,
  afterMs: number,
  zone: string,
): NextFire | null {
  // start 2 days back, so that a wall time that the zone maps to a later instant still shows
  let cursor = afterMs + buildZoneOffsetMs(afterMs, zone) - 2 * DAY_MS;

  for (let step = 0; step < MAX_SEARCH_STEPS; step += 1) {
    const wall = pickNextWallTime(schedule.repeat, cursor);

    if (wall === null) {
      return null;
    }

    cursor = wall;

    const moved = new Date(wall);

    const date = {
      year: moved.getUTCFullYear(),
      month: moved.getUTCMonth() + 1,
      day: moved.getUTCDate(),
    };

    const minute = moved.getUTCHours() * 60 + moved.getUTCMinutes();

    if (isWithinHours(schedule.hours, minute)) {
      const scheduledFor = buildLocalInstant(date, minute, zone);

      if (scheduledFor > afterMs) {
        return {
          scheduledFor,
          until: pickWindowEnd(schedule, date, minute, zone),
          dedupeKey: buildSlotKey(jobID, date, formatClock(minute)),
        };
      }
    }
  }

  return null;
}

function formatClock(minute: number): string {
  const hour = String(Math.floor(minute / 60)).padStart(2, '0');

  return `${hour}:${String(minute % 60).padStart(2, '0')}`;
}

function pickWindowEnd(
  schedule: NormalizedSchedule,
  date: LocalDate,
  fromMinute: number,
  zone: string,
): number | null {
  if (schedule.hours === null || schedule.legacy?.isOncePerWindow !== true) {
    return null;
  }

  const untilMinute = toMinuteOfDay(schedule.hours.until);
  const nextDays = untilMinute <= fromMinute ? 1 : 0;

  return buildLocalInstant(addDays(date, nextDays), untilMinute, zone);
}

// A fire of a minute or hour frequency: an instant, counted in elapsed time, so a change of the
// clock never moves it.
function pickElapsedFire(
  jobID: string,
  schedule: NormalizedSchedule,
  afterMs: number,
  zone: string,
): NextFire | null {
  let cursor = afterMs;

  for (let step = 0; step < MAX_SEARCH_STEPS; step += 1) {
    const candidate = pickNextStep(schedule, cursor, zone);
    const parts = buildZoneParts(candidate, zone);

    if (isDayAllowed(schedule.repeat, parts)) {
      if (isWithinHours(schedule.hours, parts.hour * 60 + parts.minute)) {
        return {
          scheduledFor: candidate,
          until: null,
          dedupeKey: buildInstantKey(jobID, candidate),
        };
      }

      cursor = pickHoursStart(schedule.hours, parts, zone) - 1;
    } else {
      cursor = buildLocalInstant(addDays(parts, 1), 0, zone) - 1;
    }
  }

  return null;
}

// The start of the hours that follows a minute outside them.
function pickHoursStart(hours: Hours | null, parts: ZoneParts, zone: string): number {
  const fromMinute = toMinuteOfDay(hours?.from ?? '00:00');
  const isBefore = parts.hour * 60 + parts.minute < fromMinute;
  const dayOffset = isBefore ? 0 : 1;

  return buildLocalInstant(addDays(parts, dayOffset), fromMinute, zone);
}

const EPOCH_DATE: LocalDate = { year: 1970, month: 1, day: 1 };

function pickNextStep(schedule: NormalizedSchedule, afterMs: number, zone: string): number {
  const repeat = schedule.repeat;
  const interval = repeat.interval ?? 1;

  if (repeat.frequency === 'hourly' && interval === 1) {
    return pickNextHour(afterMs, zone);
  }

  const stepMs = (repeat.frequency === 'hourly' ? HOUR_MS : MINUTE_MS) * interval;
  const anchorMs = schedule.legacy?.isEpochAnchored === true ? 0 : buildAnchor(repeat, zone);
  const count = Math.max(0, Math.floor((afterMs - anchorMs) / stepMs) + 1);

  return anchorMs + count * stepMs;
}

function buildAnchor(repeat: Repeat, zone: string): number {
  const [year = 1970, month = 1, day = 1] = (repeat.starts ?? '1970-01-01').split('-').map(Number);
  const date = repeat.starts === undefined ? EPOCH_DATE : { year, month, day };

  return buildLocalInstant(date, 0, zone);
}

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

// The days filter of the repeat: a minute or hour schedule fires only on the days it names.
function isDayAllowed(repeat: Repeat, date: LocalDate): boolean {
  const weekday = WEEKDAYS[getWeekday(date)];

  const lastDay = new Date(Date.UTC(date.year, date.month, 0)).getUTCDate();

  const isWeekday =
    repeat.byDay === undefined ||
    repeat.byDay.some((entry) => (typeof entry === 'string' ? entry : entry.day) === weekday);

  const isMonthDay =
    repeat.byMonthDay === undefined ||
    repeat.byMonthDay.some((day) => (day > 0 ? day === date.day : lastDay + day + 1 === date.day));

  const isMonth = repeat.byMonth === undefined || repeat.byMonth.includes(date.month);

  return isWeekday && isMonthDay && isMonth;
}

const HOUR_SEARCH_MINUTES = 180;

function pickNextHour(afterMs: number, zone: string): number {
  const first = (Math.floor(afterMs / MINUTE_MS) + 1) * MINUTE_MS;
  const offset = buildZoneOffsetMs(first, zone);
  const localMinute = Math.floor((first + offset) / MINUTE_MS) % 60;
  const jumped = first + ((60 - localMinute) % 60) * MINUTE_MS;

  if (buildZoneOffsetMs(jumped, zone) === offset) {
    return jumped;
  }

  // the clock changed inside the hour, so look at each minute
  for (let step = 0; step < HOUR_SEARCH_MINUTES; step += 1) {
    const candidate = first + step * MINUTE_MS;

    if (isOnTheHour(candidate, zone)) {
      return candidate;
    }
  }

  return jumped;
}

function isOnTheHour(instantMs: number, zone: string): boolean {
  return Math.floor((instantMs + buildZoneOffsetMs(instantMs, zone)) / MINUTE_MS) % 60 === 0;
}
