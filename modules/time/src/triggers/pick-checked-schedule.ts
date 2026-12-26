import { checkSchedule } from '@heynixie/timers';
import type { Schedule } from '@heynixie/timers';
import { MIN_GAP_MINUTES } from '../constants.ts';

export interface ScheduleFacts {
  readonly nowMs: number;

  // The user's IANA zone.
  readonly zone: string;
}

// The schedule with its start date filled, or why nobody can wait for it, with what to change.
export function pickCheckedSchedule(schedule: Schedule, facts: ScheduleFacts) {
  return checkSchedule(schedule, {
    nowMs: facts.nowMs,
    ownerZone: facts.zone,
    minGapMinutes: MIN_GAP_MINUTES,
  });
}
