import { buildZoneParts } from '../zone/build-zone-parts.ts';
import { checkScheduleShape } from './check-schedule-shape.ts';
import type { ScheduleRefusal } from './check-schedule-shape.ts';
import { collectNextFires } from './collect-next-fires.ts';
import { formatLocalDate } from './format-local-date.ts';
import { toFilledSchedule } from './to-filled-schedule.ts';
import type { RepeatSchedule } from './types.ts';

export interface ScheduleFacts {
  readonly nowMs: number;

  // the owner's zone, for a schedule whose zone is owner
  readonly ownerZone: string;
}

// How far ahead the first fire may lie.
const HORIZON_MS = 400 * 24 * 3_600_000;

// Pure. Refuses a mix of fields that never go together, then a schedule with no fire in the 400 days
// after now or its start date.
export function checkSchedule(given: RepeatSchedule, facts: ScheduleFacts): ScheduleRefusal | null {
  const zone = given.zone === 'owner' ? facts.ownerZone : given.zone;
  const shape = checkScheduleShape(given);

  if (shape !== null) {
    return shape;
  }

  const schedule = toFilledSchedule(given, formatLocalDate(buildZoneParts(facts.nowMs, zone)));
  const [first] = collectNextFires('check', schedule, { afterMs: facts.nowMs, zone, count: 1 });

  if (
    first === undefined ||
    first.scheduledFor > horizonStartMs(schedule, facts.nowMs) + HORIZON_MS
  ) {
    return {
      path: 'repeat',
      sentence:
        'No time of this repeat comes in the next 400 days. Check that its days, months and hours ' +
        'leave a time that exists, such as a byMonthDay that its byMonth reaches, and a time in at ' +
        'that lies inside hours.',
    };
  }

  return null;
}

// The 400 days count from now, or from the start date when that lies later, so a schedule that
// starts months ahead is judged the same whatever clock checks it.
function horizonStartMs(schedule: RepeatSchedule, nowMs: number): number {
  const startsMs = Date.parse(`${schedule.repeat.starts ?? ''}T00:00:00Z`);

  return Number.isNaN(startsMs) ? nowMs : Math.max(nowMs, startsMs);
}
