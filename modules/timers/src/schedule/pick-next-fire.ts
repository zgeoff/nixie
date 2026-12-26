import { buildInstantKey } from './build-instant-key.ts';
import { pickScheduleFire } from './pick-schedule-fire.ts';
import { toNormalizedSchedule } from './to-normalized-schedule.ts';
import type { NextFire, Timing } from './types.ts';

// The first slot of the timing strictly after the watermark, or null when none is left. Pure, over
// the runtime's zone data. The zone is an IANA zone: the caller has resolved owner.
export function pickNextFire(
  key: string,
  timing: Timing,
  afterMs: number,
  zone: string,
): NextFire | null {
  if ('at' in timing) {
    const scheduledFor = Date.parse(timing.at);

    return { scheduledFor, dedupeKey: buildInstantKey(key, scheduledFor) };
  }

  return pickScheduleFire(key, toNormalizedSchedule(timing.schedule), afterMs, zone);
}
