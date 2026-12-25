import { toStoredContent } from '@heynixie/reminders';
import type { ConversionResult, ConversionSession } from '@heynixie/v1-import/extension';
import { isRecord } from '@zgeoff/std';
import type { ImportedReminder, RepeatingOccurrence } from '../types.ts';

// snooze-dropped: it goes on without its snooze, because the time after the snoozed one has passed too.
export type RepeatingWritten =
  | { readonly kind: 'written' | 'snooze-dropped' }
  | { readonly kind: 'refused'; readonly detail: string };

type RepeatingReminder = Omit<ImportedReminder, 'occurrence'> & {
  readonly occurrence: RepeatingOccurrence;
};

interface RepeatingPorts {
  readonly carryAfterMs: (afterMs: number | null) => void;
  readonly readNowMs: () => number;
}

// How long after now a snooze that has ended moves its time, so the time is still to come when the
// store takes the snooze.
const ENDED_SNOOZE_DELAY_MS = 60_000;

// Sets the timer of an imported reminder that repeats, counting from the last time v1 handled, then
// skips each time that v1 skipped ahead and moves the time that a snooze holds.
export async function writeRepeating(
  session: ConversionSession,
  ports: RepeatingPorts,
  reminder: RepeatingReminder,
): Promise<RepeatingWritten> {
  const afterMs = reminder.occurrence.afterMs;
  const hold = reminder.occurrence.hold;
  const reminderID = reminder.reminderID;
  const when = toStoredContent(reminder.content)['when'];

  ports.carryAfterMs(afterMs);

  let result: ConversionResult;

  try {
    result = await session.act('owner', 'reminders.edit', { reminderID, when });
  } finally {
    ports.carryAfterMs(null);
  }

  let [nextAtMs, followingAtMs] = collectNextAtMs(result);

  // The timers count from now at the latest, so a skipped time that is still to come is skipped again.
  while (nextAtMs !== undefined && nextAtMs <= afterMs) {
    result = await session.act('owner', 'reminders.skip', { reminderID });

    [nextAtMs, followingAtMs] = collectNextAtMs(result);
  }

  if (result.kind === 'done' && hold !== null) {
    if (nextAtMs !== hold.slotMs) {
      const slot = new Date(hold.slotMs).toISOString();

      return {
        kind: 'refused',
        detail: `v1 snoozed its time at ${slot}, which isn't its next in v2`,
      };
    }

    const soonestMs = ports.readNowMs() + ENDED_SNOOZE_DELAY_MS;

    // A snooze can't move a time past the one after it.
    if (hold.untilMs < soonestMs && followingAtMs !== undefined && followingAtMs <= soonestMs) {
      return { kind: 'snooze-dropped' };
    }

    result = await session.act('owner', 'reminders.snooze', {
      reminderID,
      untilMs: Math.max(hold.untilMs, soonestMs),
    });
  }

  if (result.kind === 'done') {
    return { kind: 'written' };
  }

  return {
    kind: 'refused',
    detail:
      result.kind === 'asked'
        ? 'a rule asks the user about it'
        : `${result.kind}: ${result.detail}`,
  };
}

// The next times that an act on the reminder returns, or none when it was not done.
function collectNextAtMs(result: ConversionResult): readonly number[] {
  const next = result.kind === 'done' && isRecord(result.value) ? result.value['next'] : null;
  const times: readonly unknown[] = Array.isArray(next) ? next : [];

  return times.filter((time) => typeof time === 'string').map((time) => Date.parse(time));
}
