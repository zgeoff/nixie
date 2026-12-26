import { pickScheduleFire } from './pick-schedule-fire.ts';
import type { HandledSlots, NextFire, NormalizedSchedule } from './types.ts';

// The first slot after the ones a repeat has handled. In a zone further west, a local date and time
// that was handled lies ahead again, and it is passed over there.
export function pickUnhandledFire(
  key: string,
  schedule: NormalizedSchedule,
  handled: HandledSlots,
  zone: string,
): NextFire | null {
  let next = pickScheduleFire(key, schedule, handled.afterMs, zone);

  // The keys of one schedule sort as its slots do.
  while (next !== null && handled.handledKey !== null && next.dedupeKey <= handled.handledKey) {
    next = pickScheduleFire(key, schedule, next.scheduledFor, zone);
  }

  return next;
}
