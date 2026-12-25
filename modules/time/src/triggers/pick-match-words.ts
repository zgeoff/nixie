import { formatTiming } from '@heynixie/timers';
import type { z } from 'zod';
import type { atMatch, repeatsMatch } from './time-offers.ts';

type TimeMatch = z.infer<typeof atMatch> | z.infer<typeof repeatsMatch>;

// What a wait for a time asks for, in words, or null when the words would leave out a part of the
// schedule that changes when it comes.
export function pickMatchWords(match: TimeMatch, zone: string): string | null {
  return 'schedule' in match && hasUnsaidPart(match.schedule) ? null : formatTiming(match, zone);
}

// The words name a start date only for a repeat that skips periods, and never say that a missed time
// is passed over.
function hasUnsaidPart(schedule: z.infer<typeof repeatsMatch>['schedule']): boolean {
  const repeat = schedule.repeat;

  return (
    schedule.catchUp === 'skip' || (repeat.starts !== undefined && (repeat.interval ?? 1) === 1)
  );
}
