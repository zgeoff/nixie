import type { Trigger } from '../schedule/types.ts';

// The IANA zone a trigger reads in. A one-shot carries its own offset, so any zone serves it.
export function resolveZone(trigger: Trigger, ownerZone: string): string {
  if ('at' in trigger || trigger.schedule.zone === 'owner') {
    return ownerZone;
  }

  return trigger.schedule.zone;
}
