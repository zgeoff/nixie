import { pickNextFire } from './pick-next-fire.ts';
import { toNormalizedSchedule } from './to-normalized-schedule.ts';
import type { NextFire, Timing } from './types.ts';
import { walkSchedule } from './walk-schedule.ts';

export interface NextFiresQuery {
  readonly afterMs: number;

  // the IANA zone the timing reads in
  readonly zone: string;
  readonly count: number;
}

// The next slots of a timing after the watermark, oldest first. It stops early when the timing
// has none left.
export function collectNextFires(key: string, timing: Timing, query: NextFiresQuery): NextFire[] {
  if (!(query.count > 0)) {
    return [];
  }

  if ('at' in timing) {
    const fire = pickNextFire(key, timing, query.afterMs, query.zone);

    return fire && fire.scheduledFor > query.afterMs ? [fire] : [];
  }

  const fires: NextFire[] = [];
  let cursor = query.afterMs;

  for (const fire of walkSchedule(
    key,
    toNormalizedSchedule(timing.schedule),
    query.afterMs,
    query.zone,
  )) {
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
