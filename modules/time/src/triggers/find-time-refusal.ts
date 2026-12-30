import type { AskedWait } from '@heynixie/threads';
import { checkSchedule } from '@heynixie/timers';
import { buildTimeReading } from '../build-time-reading.ts';
import { MIN_GAP_MINUTES } from '../constants.ts';
import type { TIME_OFFERS } from './time-offers.ts';

interface TimeFacts {
  readonly nowMs: number;

  // The user's IANA zone.
  readonly zone: string;
}

// Why nobody can wait for a time, in a sentence that says what to change, or null: one that has
// passed, or a schedule whose times never come or come too close together.
export function findTimeRefusal(
  asked: AskedWait<typeof TIME_OFFERS>,
  facts: TimeFacts,
): string | null {
  if (asked.name === 'at') {
    return asked.match.at > facts.nowMs
      ? null
      : `That time has already passed. Pick a time in the future. It is ${buildTimeReading(facts.nowMs, facts.zone).local} now.`;
  }

  const refusal = checkSchedule(asked.match.schedule, {
    nowMs: facts.nowMs,
    ownerZone: facts.zone,
    minGapMinutes: MIN_GAP_MINUTES,
  });

  return refusal?.sentence ?? null;
}
