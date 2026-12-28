import { toNormalizedSchedule } from './to-normalized-schedule.ts';
import type { NextFire, Schedule } from './types.ts';
import { walkSchedule } from './walk-schedule.ts';

interface NextFiresQuery {
  readonly afterMs: number;

  // the IANA zone the schedule reads in
  readonly zone: string;
  readonly count: number;
}

// The next slots of a schedule after the watermark, oldest first. It stops early when the schedule
// has none left.
export function collectNextFires(
  key: string,
  schedule: Schedule,
  query: NextFiresQuery,
): NextFire[] {
  if (!(query.count > 0)) {
    return [];
  }

  const fires: NextFire[] = [];
  let cursor = query.afterMs;

  for (const fire of walkSchedule(key, toNormalizedSchedule(schedule), query.afterMs, query.zone)) {
    if (fire.scheduledFor <= cursor) {
      break;
    }

    fires.push(fire);

    if (fires.length >= query.count) {
      break;
    }

    cursor = fire.scheduledFor;
  }

  return fires;
}
