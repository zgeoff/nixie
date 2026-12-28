import { pickScheduleFire } from './pick-schedule-fire.ts';
import { toNormalizedSchedule } from './to-normalized-schedule.ts';
import type { NextFire, Schedule } from './types.ts';

// The first slot of the schedule strictly after the watermark, or null when none is left. Pure, over
// the runtime's zone data. The zone is an IANA zone: the caller has resolved owner.
export function pickNextFire(
  key: string,
  schedule: Schedule,
  afterMs: number,
  zone: string,
): NextFire | null {
  return pickScheduleFire(key, toNormalizedSchedule(schedule), afterMs, zone);
}
