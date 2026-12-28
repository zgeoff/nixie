import { pickNextFire } from '@heynixie/timers';
import { pickReminderZone } from '../state/pick-reminder-zone.ts';
import type { ReminderWhen } from '../types.ts';

// The first time a reminder would come if it were set now, or null when it never would.
export function pickFirstTime(when: ReminderWhen, nowMs: number, zone: string): number | null {
  if ('at' in when) {
    return when.at;
  }

  const next = pickNextFire('first', when.schedule, nowMs, pickReminderZone(when, zone));

  return next?.scheduledFor ?? null;
}
