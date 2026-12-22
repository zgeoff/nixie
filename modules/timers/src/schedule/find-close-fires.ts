import { buildZoneOffsetMs } from '../zone/build-zone-offset-ms.ts';
import { collectNextFires } from './collect-next-fires.ts';
import { isWithinHours } from './is-within-hours.ts';
import { pickNextFire } from './pick-next-fire.ts';
import { toMinuteOfDay } from './to-minute-of-day.ts';
import type { RepeatSchedule } from './types.ts';

export interface CloseFiresQuery {
  readonly nowMs: number;

  // the IANA zone the schedule reads in
  readonly zone: string;
  readonly minGapMs: number;

  // the span whose changes of the clocks it looks at
  readonly fromMs: number;
  readonly untilMs: number;
}

// Where 2 fires lie closer than the minimum gap: by the schedule itself, or only as the clocks
// change at an instant.
export type CloseFires =
  | { readonly kind: 'schedule' }
  | { readonly kind: 'clock-change'; readonly atMs: number };

// The first 2 fires that lie too close, or null. Fires at local times keep their distance on every
// day, so it compares the times of one day, the ends of 2 days in a row, and the fires around each
// change of the clocks.
export function findCloseFires(
  schedule: RepeatSchedule,
  query: CloseFiresQuery,
): CloseFires | null {
  const times = schedule.repeat.at;

  if (times === undefined) {
    return hasCloseFires(schedule, query) ? { kind: 'schedule' } : null;
  }

  if (hasCloseTimes(schedule, times, query)) {
    return { kind: 'schedule' };
  }

  const atMs = findCloseClockChange(schedule, query);

  return atMs === null ? null : { kind: 'clock-change', atMs };
}

// How many of the next fires a walk looks at.
const WALKED_FIRES = 60;

function hasCloseFires(schedule: RepeatSchedule, query: CloseFiresQuery): boolean {
  const fires = collectNextFires(
    'check',
    { schedule },
    { afterMs: query.nowMs, zone: query.zone, count: WALKED_FIRES },
  );

  return fires.some((fire, index) => {
    const before = fires[index - 1];

    return before !== undefined && fire.scheduledFor - before.scheduledFor < query.minGapMs;
  });
}

const MINUTE_MS = 60_000;
const DAY_MINUTES = 24 * 60;

function hasCloseTimes(
  schedule: RepeatSchedule,
  times: readonly string[],
  query: CloseFiresQuery,
): boolean {
  const hours = schedule.hours ?? null;
  const fired = times.filter((time) => isWithinHours(hours, toMinuteOfDay(time))).toSorted();
  const minutes = fired.map((time) => toMinuteOfDay(time));
  const minGapMinutes = query.minGapMs / MINUTE_MS;

  const isCloseInDay = minutes.some((minute, index) => {
    const before = minutes[index - 1];

    return before !== undefined && minute - before < minGapMinutes;
  });

  const first = fired.at(0);
  const last = fired.at(-1);

  if (isCloseInDay || first === undefined || last === undefined) {
    return isCloseInDay;
  }

  const overnight = DAY_MINUTES - toMinuteOfDay(last) + toMinuteOfDay(first);

  // Only a schedule that fires on 2 days in a row meets itself at midnight.
  return (
    overnight < minGapMinutes &&
    hasCloseFires({ ...schedule, repeat: { ...schedule.repeat, at: [first, last] } }, query)
  );
}

// The first change of the clocks with 2 fires too close across it, or null.
function findCloseClockChange(schedule: RepeatSchedule, query: CloseFiresQuery): number | null {
  for (const changeMs of collectClockChanges(query)) {
    let before: number | null = null;
    let fire = pickFireAfter(schedule, query, changeMs - query.minGapMs);

    while (fire !== null && fire < changeMs + query.minGapMs) {
      if (before !== null && fire - before < query.minGapMs) {
        return changeMs;
      }

      before = fire;
      fire = pickFireAfter(schedule, query, fire);
    }
  }

  return null;
}

const DAY_MS = DAY_MINUTES * MINUTE_MS;

// The first instant of each new offset from UTC in the span, to the minute.
function collectClockChanges(query: CloseFiresQuery): number[] {
  const changes: number[] = [];
  const startMs = Math.floor(query.fromMs / MINUTE_MS) * MINUTE_MS;

  for (let dayMs = startMs; dayMs < query.untilMs; dayMs += DAY_MS) {
    const offset = buildZoneOffsetMs(dayMs, query.zone);

    if (buildZoneOffsetMs(dayMs + DAY_MS, query.zone) !== offset) {
      let low = 0;
      let high = DAY_MINUTES;

      while (high - low > 1) {
        const middle = Math.floor((low + high) / 2);

        if (buildZoneOffsetMs(dayMs + middle * MINUTE_MS, query.zone) === offset) {
          low = middle;
        } else {
          high = middle;
        }
      }

      changes.push(dayMs + high * MINUTE_MS);
    }
  }

  return changes;
}

function pickFireAfter(
  schedule: RepeatSchedule,
  query: CloseFiresQuery,
  afterMs: number,
): number | null {
  const fire = pickNextFire('check', { schedule }, Math.max(afterMs, query.nowMs), query.zone);

  return fire?.scheduledFor ?? null;
}
