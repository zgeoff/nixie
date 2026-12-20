import { formatDueTime } from './format-due-time.ts';
import { formatGap } from './format-gap.ts';

export interface ReminderArrival {
  readonly dueAtMs: number;

  // When the reminder reaches the conversation. It fires and is delivered in one transaction, so
  // this is the later of the two, as v1 counts it: a reminder that fires on time still waits when
  // the conversation can't take it.
  readonly arrivedAtMs: number;
  readonly zone: string;
}

const onTimeLimitMs = 60_000;

// v1's words for a reminder that arrives more than a minute after its time, or null for one on
// time: "It was set for Sat 8 May, 18:00, Sydney, and fired 1 h 39 min late."
export function formatLateLine(arrival: ReminderArrival): string | null {
  const lateMs = arrival.arrivedAtMs - arrival.dueAtMs;

  if (lateMs <= onTimeLimitMs) {
    return null;
  }

  const setFor = formatDueTime(arrival.dueAtMs, arrival.zone, arrival.arrivedAtMs);

  return `It was set for ${setFor}, and fired ${formatGap(lateMs)} late.`;
}
