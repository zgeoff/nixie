import { toStoredContent } from '@heynixie/reminders';
import type { ConversionResult, ConversionSession } from '@heynixie/v1-import/extension';
import { isRecord } from '@zgeoff/std';
import type { ImportedReminder, RepeatingOccurrence } from '../types.ts';

export type RepeatingWritten =
  | { readonly kind: 'written' }
  | { readonly kind: 'refused'; readonly detail: string };

type RepeatingReminder = Omit<ImportedReminder, 'occurrence'> & {
  readonly occurrence: RepeatingOccurrence;
};

// Sets the timer of an imported reminder that repeats, counting from the last time v1 handled, then
// skips each time that v1 skipped ahead and moves the time that a snooze holds.
export async function writeRepeating(
  session: ConversionSession,
  carryAfterMs: (afterMs: number | null) => void,
  reminder: RepeatingReminder,
): Promise<RepeatingWritten> {
  const afterMs = reminder.occurrence.afterMs;
  const hold = reminder.occurrence.hold;
  const reminderID = reminder.reminderID;
  const when = toStoredContent(reminder.content)['when'];

  carryAfterMs(afterMs);

  let result: ConversionResult;

  try {
    result = await session.act('owner', 'reminders.edit', { reminderID, when });
  } finally {
    carryAfterMs(null);
  }

  let nextAtMs = pickNextAtMs(result);

  // The timers count from now at the latest, so a skipped time that is still to come is skipped again.
  while (nextAtMs !== null && nextAtMs <= afterMs) {
    result = await session.act('owner', 'reminders.skip', { reminderID });

    nextAtMs = pickNextAtMs(result);
  }

  if (result.kind === 'done' && hold !== null) {
    if (nextAtMs !== hold.slotMs) {
      const slot = new Date(hold.slotMs).toISOString();

      return {
        kind: 'refused',
        detail: `v1 snoozed its time at ${slot}, which isn't its next in v2`,
      };
    }

    result = await session.act('owner', 'reminders.snooze', { reminderID, untilMs: hold.untilMs });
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

// The first of the times that an act on the reminder returns, or null when it was not done.
function pickNextAtMs(result: ConversionResult): number | null {
  const next = result.kind === 'done' && isRecord(result.value) ? result.value['next'] : null;
  const first: unknown = Array.isArray(next) ? next[0] : null;

  return typeof first === 'string' ? Date.parse(first) : null;
}
