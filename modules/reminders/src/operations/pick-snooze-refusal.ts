import type { PostponeRefusal } from '@heynixie/timers';
import { match } from 'ts-pattern';
import { formatLocalTime } from './format-local-time.ts';
import { MOVABLE_KINDS } from './read-movable-reminder.ts';
import { NO_NEXT_TIME, PAST } from './reminder-refusal.ts';
import type { ReminderRefusal } from './reminder-refusal.ts';

export const SNOOZE_KINDS = [...MOVABLE_KINDS, 'past', 'not-later', 'too-far'] as const;

type SnoozeRefusal = ReminderRefusal<(typeof SNOOZE_KINDS)[number]>;

// What to say of a time that the next one can't move to, with the time in the way in the reminder's
// zone.
export function pickSnoozeRefusal(refusal: PostponeRefusal, zone: string): SnoozeRefusal {
  return match(refusal)
    .returnType<SnoozeRefusal>()
    .with({ kind: 'not-pending' }, () => NO_NEXT_TIME)
    .with({ kind: 'past' }, () => PAST)
    .with({ kind: 'not-later' }, (early) => ({
      kind: early.kind,
      sentence: `The next time is ${formatLocalTime(early.nextAtMs, zone)}, and a snooze holds it until a later time. Pick a time after it.`,
    }))
    .with({ kind: 'too-far' }, (late) => ({
      kind: late.kind,
      sentence: `The time after the next is ${formatLocalTime(late.followingAtMs, zone)}, and a snooze must end before it. Pick an earlier time, or skip the next time instead.`,
    }))
    .exhaustive();
}
