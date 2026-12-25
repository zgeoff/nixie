import type { ReminderWhen } from '../types.ts';

// The IANA zone a reminder's times read in: the one its schedule names, or else the user's.
export function pickReminderZone(when: ReminderWhen, userZone: string): string {
  if ('at' in when) {
    return userZone;
  }

  const own = when.schedule.zone;

  return own === 'owner' ? userZone : own;
}
