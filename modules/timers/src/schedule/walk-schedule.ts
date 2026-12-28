import { buildLocalInstant } from '../zone/build-local-instant.ts';
import { buildZoneOffsetMs } from '../zone/build-zone-offset-ms.ts';
import { buildZoneParts } from '../zone/build-zone-parts.ts';
import type { LocalDate, ZoneParts } from '../zone/types.ts';
import { addDays } from './add-days.ts';
import { buildInstantKey } from './build-instant-key.ts';
import { buildSlotKey } from './build-slot-key.ts';
import { getWeekday } from './get-weekday.ts';
import { isWithinHours } from './is-within-hours.ts';
import { makeNextWallTime } from './make-next-wall-time.ts';
import { toMinuteOfDay } from './to-minute-of-day.ts';
import type { Hours, NextFire, NormalizedSchedule, Repeat } from './types.ts';

export function walkSchedule(
  key: string,
  schedule: NormalizedSchedule,
  afterMs: number,
  zone: string,
): Generator<NextFire, void> {
  const frequency = schedule.repeat.frequency;

  return frequency === 'minutely' || frequency === 'hourly'
    ? walkElapsed(key, schedule, afterMs, zone)
    : walkCalendar(key, schedule, afterMs, zone);
}

// A bound on the search, for a rule that the hours or the days rule out for good.
const MAX_SEARCH_STEPS = 10_000;

// A fire of a minute or hour frequency: an instant, counted in elapsed time, so a change of the
// clock never moves it.
function* walkElapsed(
  key: string,
  schedule: NormalizedSchedule,
  afterMs: number,
  zone: string,
): Generator<NextFire, void> {
  const offsetAt = (instantMs: number) => buildZoneOffsetMs(instantMs, zone);
  const anchorMs = buildAnchor(schedule.repeat, offsetAt);
  let cursor = afterMs;
  let remaining = MAX_SEARCH_STEPS;

  while (remaining > 0) {
    remaining -= 1;

    const candidate = pickNextStep(schedule, cursor, zone, anchorMs);
    const parts = buildZoneParts(candidate, zone);

    if (isDayAllowed(schedule.repeat, parts)) {
      if (isWithinHours(schedule.hours, parts.hour * 60 + parts.minute)) {
        yield {
          scheduledFor: candidate,
          dedupeKey: buildInstantKey(key, candidate),
        };

        cursor = candidate;
        remaining = MAX_SEARCH_STEPS;
        continue;
      }

      const openingMs = pickHoursStart(schedule.hours, parts, offsetAt);

      // A backward change can reopen the window or put its first opening behind us.
      cursor =
        openingMs <= candidate || offsetAt(openingMs) < offsetAt(candidate)
          ? candidate
          : openingMs - 1;
    } else {
      cursor = buildLocalInstant(addDays(parts, 1), 0, offsetAt) - 1;
    }
  }
}

const EPOCH_DATE: LocalDate = { year: 1970, month: 1, day: 1 };

function buildAnchor(repeat: Repeat, offsetAt: (instantMs: number) => number): number {
  const [year = 1970, month = 1, day = 1] = (repeat.starts ?? '1970-01-01').split('-').map(Number);
  const date = repeat.starts === undefined ? EPOCH_DATE : { year, month, day };

  return buildLocalInstant(date, 0, offsetAt);
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

function pickNextStep(
  schedule: NormalizedSchedule,
  afterMs: number,
  zone: string,
  anchorMs: number,
): number {
  const repeat = schedule.repeat;
  const interval = repeat.interval ?? 1;

  if (repeat.frequency === 'hourly' && interval === 1) {
    return pickNextHour(Math.max(afterMs, anchorMs - 1), zone);
  }

  const stepMs = (repeat.frequency === 'hourly' ? HOUR_MS : MINUTE_MS) * interval;
  const count = Math.max(0, Math.floor((afterMs - anchorMs) / stepMs) + 1);

  return anchorMs + count * stepMs;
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

// The start of the hours that follows a minute outside them.
function pickHoursStart(
  hours: Hours | null,
  parts: ZoneParts,
  offsetAt: (instantMs: number) => number,
): number {
  const fromMinute = toMinuteOfDay(hours?.from ?? '00:00');
  const isBefore = parts.hour * 60 + parts.minute < fromMinute;
  const dayOffset = isBefore ? 0 : 1;

  return buildLocalInstant(addDays(parts, dayOffset), fromMinute, offsetAt);
}

const DAY_MS = 24 * HOUR_MS;

// A fire of a calendar frequency: a local date and time, which the zone maps onto its clock.
function* walkCalendar(
  key: string,
  schedule: NormalizedSchedule,
  afterMs: number,
  zone: string,
): Generator<NextFire, void> {
  const offsets = new Map<number, number>();

  const offsetAt = (instantMs: number) => {
    const known = offsets.get(instantMs);

    if (known !== undefined) {
      return known;
    }

    const offset = buildZoneOffsetMs(instantMs, zone);

    offsets.set(instantMs, offset);

    return offset;
  };

  const nextWall = makeNextWallTime(schedule.repeat);
  let latest = afterMs;

  // start 2 days back, so that a wall time that the zone maps to a later instant still shows
  let cursor = afterMs + offsetAt(afterMs) - 2 * DAY_MS;
  let remaining = MAX_SEARCH_STEPS;

  while (remaining > 0) {
    remaining -= 1;

    const wall = nextWall(cursor);

    if (wall === null) {
      return;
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
      const scheduledFor = buildLocalInstant(date, minute, offsetAt);

      if (scheduledFor > latest) {
        latest = scheduledFor;

        // Date.UTC maps years 0 through 99 to 1900 through 1999.
        cursor = Math.max(cursor, latest + offsetAt(latest) - 2 * DAY_MS);
        remaining = MAX_SEARCH_STEPS;

        yield {
          scheduledFor,
          dedupeKey: buildSlotKey(key, date, formatClock(minute)),
        };
      }
    }
  }
}

function formatClock(minute: number): string {
  const hour = String(Math.floor(minute / 60)).padStart(2, '0');

  return `${hour}:${String(minute % 60).padStart(2, '0')}`;
}
