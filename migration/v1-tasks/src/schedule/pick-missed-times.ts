import { checkSchedule, parseTiming, pickDueFire } from '@heynixie/timers';
import type { SkipReason } from '@heynixie/timers';
import type { TaskWait } from './pick-wait-input';

export interface MissedTimesFacts {
  readonly wait: Exclude<TaskWait, { readonly on: 'conversation.quiet' }>;

  // The time the wait counts from.
  readonly afterMs: number;
  readonly nowMs: number;
  readonly userZone: string;
}

// none: no time came due. catch-up: the task runs once, for the newest. skip: it runs for none.
export type MissedTimes =
  | { readonly kind: 'none' }
  | { readonly kind: 'catch-up'; readonly dueCount: number }
  | { readonly kind: 'skip'; readonly dueCount: number; readonly reason: SkipReason };

// The times that came due between the one the wait counts from and now, and what the first start does
// with them.
export function pickMissedTimes(facts: MissedTimesFacts): MissedTimes {
  if (facts.wait.on === 'time.at') {
    return facts.wait.match.at <= facts.nowMs
      ? { kind: 'catch-up', dueCount: 1 }
      : { kind: 'none' };
  }

  const parsed = parseTiming(facts.wait.match);

  if (parsed.kind === 'invalid' || !('schedule' in parsed.input)) {
    return { kind: 'none' };
  }

  const checked = checkSchedule(parsed.input.schedule, {
    nowMs: facts.afterMs,
    ownerZone: facts.userZone,
    minGapMinutes: 0,
  });

  if (checked.status === 'refused') {
    return { kind: 'none' };
  }

  const zone = checked.schedule.zone;

  const due = pickDueFire({
    key: 'missed',
    timing: { schedule: checked.schedule },
    afterMs: facts.afterMs,
    catchesUpAnyTime: true,
    zone: zone === 'owner' ? facts.userZone : zone,
    nowMs: facts.nowMs,
  });

  if (due.kind === 'none') {
    return { kind: 'none' };
  }

  const dueCount = due.missedCount + 1;

  return due.kind === 'fire'
    ? { kind: 'catch-up', dueCount }
    : { kind: 'skip', dueCount, reason: due.reason };
}
