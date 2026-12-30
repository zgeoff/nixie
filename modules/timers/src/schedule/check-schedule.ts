import { buildZoneParts } from '../zone/build-zone-parts.ts';
import { checkScheduleShape } from './check-schedule-shape.ts';
import type { ScheduleRefusal } from './check-schedule-shape.ts';
import { collectNextFires } from './collect-next-fires.ts';
import { formatLocalDate } from './format-local-date.ts';
import { toFilledSchedule } from './to-filled-schedule.ts';
import type { RepeatSchedule } from './types.ts';

export type ScheduleCheck =
  | { readonly status: 'ok'; readonly schedule: RepeatSchedule }
  | ({ readonly status: 'refused' } & ScheduleRefusal);

export interface ScheduleFacts {
  readonly nowMs: number;

  // the owner's zone, for a schedule whose zone is owner
  readonly ownerZone: string;

  readonly minGapMinutes?: number;
}

// How many of the next fires the check looks at, and how far ahead the first one may lie.
const CHECKED_FIRES = 60;
const HORIZON_MS = 400 * 24 * 3_600_000;
const MINUTE_MS = 60_000;

// Pure. Refuses a mix of fields that never go together, fills the start date, then refuses a
// schedule with no fire in the 400 days after now or its start date. Checks the next fires for
// a minimum gap when given one.
export function checkSchedule(given: RepeatSchedule, facts: ScheduleFacts): ScheduleCheck {
  const zone = given.zone === 'owner' ? facts.ownerZone : given.zone;
  const shape = checkScheduleShape(given);

  if (shape !== null) {
    return { status: 'refused', ...shape };
  }

  const schedule = toFilledSchedule(given, formatLocalDate(buildZoneParts(facts.nowMs, zone)));

  const fires = collectNextFires('check', schedule, {
    afterMs: facts.nowMs,
    zone,
    count: facts.minGapMinutes === undefined ? 1 : CHECKED_FIRES,
  });

  const [first] = fires;

  if (
    first === undefined ||
    first.scheduledFor > horizonStartMs(schedule, facts.nowMs) + HORIZON_MS
  ) {
    return {
      status: 'refused',
      code: 'NO_FIRE',
      path: 'repeat',
      sentence:
        'No time of this repeat comes in the next 400 days. Check that its days, months and hours ' +
        'leave a time that exists, such as a byMonthDay that its byMonth reaches, and a time in at ' +
        'that lies inside hours.',
    };
  }

  if (facts.minGapMinutes === undefined) {
    return { status: 'ok', schedule };
  }

  const gapMs = fires.reduce(
    (smallest, fire, index) =>
      index === 0
        ? smallest
        : Math.min(smallest, fire.scheduledFor - (fires[index - 1]?.scheduledFor ?? 0)),
    Number.POSITIVE_INFINITY,
  );

  if (gapMs < facts.minGapMinutes * MINUTE_MS) {
    return {
      status: 'refused',
      code: 'MIN_GAP',
      path: 'repeat',
      sentence: `Times must come at least ${facts.minGapMinutes} minutes apart, and 2 of these are closer. Widen the interval, or drop a time from at.`,
    };
  }

  return { status: 'ok', schedule };
}

// The 400 days count from now, or from the start date when that lies later, so a schedule that
// starts months ahead is judged the same whatever clock checks it.
function horizonStartMs(schedule: RepeatSchedule, nowMs: number): number {
  const startsMs = Date.parse(`${schedule.repeat.starts ?? ''}T00:00:00Z`);

  return Number.isNaN(startsMs) ? nowMs : Math.max(nowMs, startsMs);
}
