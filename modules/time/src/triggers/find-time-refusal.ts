import type { AskedWait } from '@heynixie/threads';
import { buildTimeReading } from '../build-time-reading.ts';
import { pickCheckedSchedule } from './pick-checked-schedule.ts';
import type { ScheduleFacts } from './pick-checked-schedule.ts';
import type { TIME_OFFERS } from './time-offers.ts';

// Why nobody can wait for a time, in a sentence that says what to change, or null: one that has
// passed, or a schedule whose times never come or come too close together.
export function findTimeRefusal(
  asked: AskedWait<typeof TIME_OFFERS>,
  facts: ScheduleFacts,
): string | null {
  if (asked.name === 'at') {
    return asked.match.at > facts.nowMs
      ? null
      : `That time has already passed. Pick a time in the future. It is ${buildTimeReading(facts.nowMs, facts.zone).local} now.`;
  }

  const checked = pickCheckedSchedule(asked.match.schedule, facts);

  return checked.status === 'refused' ? checked.sentence : null;
}
