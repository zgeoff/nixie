import type { NextFire, NormalizedSchedule } from './types.ts';
import { walkSchedule } from './walk-schedule.ts';

export function pickScheduleFire(
  key: string,
  schedule: NormalizedSchedule,
  afterMs: number,
  zone: string,
): NextFire | null {
  return walkSchedule(key, schedule, afterMs, zone).next().value ?? null;
}
