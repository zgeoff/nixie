import type { Trigger } from '../schedule/types.ts';

// The IANA zone a trigger reads in. A one-shot carries its own offset, so any zone serves it.
export function resolveZone(trigger: Trigger, ownerZone: string): string {
  if ('at' in trigger || trigger.schedule.zone === 'owner') {
    return ownerZone;
  }

  return trigger.schedule.zone;
}

// The owner's zone when the trigger follows it, so a change of zone arms the job again; else null.
export function pickFollowedZone(trigger: Trigger, ownerZone: string): string | null {
  return 'schedule' in trigger && trigger.schedule.zone === 'owner' ? ownerZone : null;
}
