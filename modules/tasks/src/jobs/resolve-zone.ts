import type { JobTiming } from '../types.ts';

// The IANA zone a timing reads in. A one-shot carries its own offset, so any zone serves it.
export function resolveZone(timing: JobTiming, ownerZone: string): string {
  if ('at' in timing || timing.schedule.zone === 'owner') {
    return ownerZone;
  }

  return timing.schedule.zone;
}

// The owner's zone when the timing follows it, so a change of zone arms the job again; else null.
export function pickFollowedZone(timing: JobTiming, ownerZone: string): string | null {
  return 'schedule' in timing && timing.schedule.zone === 'owner' ? ownerZone : null;
}
