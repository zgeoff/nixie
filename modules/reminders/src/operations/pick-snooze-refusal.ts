import type { PostponeRefusal } from '@heynixie/timers';
import { match } from 'ts-pattern';
import { formatDueTime } from '../delivery/format-due-time.ts';
import { MOVABLE_KINDS } from './read-movable-reminder.ts';
import { NO_NEXT_TIME, PAST } from './reminder-refusal.ts';
import type { ReminderRefusal } from './reminder-refusal.ts';

export const SNOOZE_KINDS = [...MOVABLE_KINDS, 'past', 'not-later', 'too-far'] as const;

type SnoozeRefusal = ReminderRefusal<(typeof SNOOZE_KINDS)[number]>;

// What to say of a time that the next one can't move to, with the time in the way in the user's zone.
export function pickSnoozeRefusal(
  refusal: PostponeRefusal,
  zone: string,
  nowMs: number,
): SnoozeRefusal {
  return match(refusal)
    .returnType<SnoozeRefusal>()
    .with({ kind: 'not-pending' }, () => NO_NEXT_TIME)
    .with({ kind: 'past' }, () => PAST)
    .with({ kind: 'not-later' }, (early) => ({
      kind: early.kind,
      sentence: `The next time is ${formatDueTime(early.nextAtMs, zone, nowMs)}, and a snooze holds it until a later time. Pick a time after it.`,
    }))
    .with({ kind: 'too-far' }, (late) => ({
      kind: late.kind,
      sentence: `The time after the next is ${formatDueTime(late.followingAtMs, zone, nowMs)}, and a snooze must end before it. Pick an earlier time, or use reminders_skip to drop the next time.`,
    }))
    .exhaustive();
}
