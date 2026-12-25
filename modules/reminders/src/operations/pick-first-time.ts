import { pickNextFire } from '@heynixie/timers';
import type { ReminderWhen } from '../types.ts';

// The first time a reminder would come if it were set now, or null when it never would.
export function pickFirstTime(when: ReminderWhen, nowMs: number, zone: string): number | null {
  if ('at' in when) {
    return when.at;
  }

  const own = when.schedule.zone;
  const readIn = own === 'owner' ? zone : own;
  const next = pickNextFire('first', when, nowMs, readIn);

  return next?.scheduledFor ?? null;
}
