import { LATE_MS } from '../constants.ts';
import { getIntervalMs } from './get-interval-ms.ts';
import type { NormalizedSchedule } from './types.ts';

// How late a time of the schedule may come. Later than this, it passes.
export function getLateLimitMs(schedule: Pick<NormalizedSchedule, 'repeat' | 'catchUp'>): number {
  return schedule.catchUp === 'skip'
    ? LATE_MS
    : Math.max(LATE_MS, getIntervalMs(schedule.repeat) / 2);
}
