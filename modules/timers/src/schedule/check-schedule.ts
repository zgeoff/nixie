import { buildZoneParts } from '../zone/build-zone-parts.ts';
import { checkScheduleShape } from './check-schedule-shape.ts';
import type { ScheduleRefusal } from './check-schedule-shape.ts';
import { findCloseFires } from './find-close-fires.ts';
import { formatLocalDate } from './format-local-date.ts';
import { pickNextFire } from './pick-next-fire.ts';
import type { RepeatSchedule } from './types.ts';

export type ScheduleCheck =
  | { readonly status: 'ok'; readonly schedule: RepeatSchedule }
  | ({ readonly status: 'refused' } & ScheduleRefusal);

export interface ScheduleFacts {
  readonly nowMs: number;

  // the owner's zone, for a schedule whose zone is owner
  readonly ownerZone: string;

  // the shortest gap between 2 fires
  readonly minGapMinutes: number;
}

// How far ahead the first fire may lie, and how far the check looks for changes of the clocks.
const DAY_MS = 24 * 3_600_000;
const HORIZON_MS = 400 * DAY_MS;
const MINUTE_MS = 60_000;

// Pure. Refuses a mix of fields that never go together, fills the start date, then refuses a
// schedule with no fire in the 400 days after now or its start date, and one with 2 fires closer
// than the minimum gap, also where the clocks change in those days.
export function checkSchedule(given: RepeatSchedule, facts: ScheduleFacts): ScheduleCheck {
  const zone = given.zone === 'owner' ? facts.ownerZone : given.zone;
  const shape = checkScheduleShape(given);

  if (shape !== null) {
    return { status: 'refused', ...shape };
  }

  const schedule = buildFilledSchedule(given, facts.nowMs, zone);
  const first = pickNextFire('check', { schedule }, facts.nowMs, zone);
  const startMs = horizonStartMs(schedule, facts.nowMs);

  if (first === null || first.scheduledFor > startMs + HORIZON_MS) {
    return {
      status: 'refused',
      code: 'NO_FIRE',
      path: 'repeat',
      sentence:
        'This schedule has no fire in the next 400 days. Check that its days, months and hours ' +
        'leave a time that exists, such as a byMonthDay that its byMonth reaches, and a time in at ' +
        'that lies inside hours.',
    };
  }

  const close = findCloseFires(schedule, {
    nowMs: facts.nowMs,
    zone,
    minGapMs: facts.minGapMinutes * MINUTE_MS,
    fromMs: startMs - DAY_MS,
    untilMs: startMs + HORIZON_MS,
  });

  if (close !== null) {
    return {
      status: 'refused',
      code: 'MIN_GAP',
      path: 'repeat',
      sentence:
        close.kind === 'schedule'
          ? `A schedule fires at most every ${facts.minGapMinutes} minutes, and 2 of its next fires lie closer than that. Widen the interval, or drop a time from at.`
          : `On ${formatLocalDate(buildZoneParts(close.atMs, zone))} the clocks change, and 2 fires of this schedule lie less than ${facts.minGapMinutes} minutes apart. Move or drop a time from at.`,
    };
  }

  return { status: 'ok', schedule };
}

// The schedule with the start date it counts from, and its times in order with none twice.
function buildFilledSchedule(given: RepeatSchedule, nowMs: number, zone: string): RepeatSchedule {
  const starts = given.repeat.starts ?? formatLocalDate(buildZoneParts(nowMs, zone));
  const at = given.repeat.at === undefined ? {} : { at: [...new Set(given.repeat.at)].toSorted() };

  return { ...given, repeat: { ...given.repeat, ...at, starts } };
}

// The 400 days count from now, or from the start date when that lies later, so a schedule that
// starts months ahead is judged the same whatever clock checks it.
function horizonStartMs(schedule: RepeatSchedule, nowMs: number): number {
  const startsMs = Date.parse(`${schedule.repeat.starts ?? ''}T00:00:00Z`);

  return Number.isNaN(startsMs) ? nowMs : Math.max(nowMs, startsMs);
}
