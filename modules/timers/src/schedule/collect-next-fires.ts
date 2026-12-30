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
  const fires: NextFire[] = [];

  for (const fire of walkSchedule(key, toNormalizedSchedule(schedule), query.afterMs, query.zone)) {
    fires.push(fire);

    if (fires.length >= query.count) {
      break;
    }
  }

  return fires;
}
