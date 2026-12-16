import type { Mismatch } from '@heynixie/v1-import/extension';
import type { ImportedReminder } from './types';

export interface StagedReminderEvent {
  readonly kind: string;
  readonly origin: string;
  readonly payload: Readonly<Record<string, unknown>> | null;
}

export interface StagedTimer {
  readonly key: string;
  readonly topic: string;
  readonly due_at_ms: number;
  readonly next_try_at_ms: number;
  readonly state: string;
  readonly payload: string | null;
}

export interface StagedReminders {
  // the events whose subject is each v1 reminder, in seq order; a timer's subject is the timer
  readonly events: ReadonlyMap<string, readonly StagedReminderEvent[]>;
  readonly timers: readonly StagedTimer[];

  // every reminder the staged store holds events for, whether v1 has it or not
  readonly stagedReminderIDs: readonly string[];
}

// Compares the staged store with what v1 says each reminder is. A pending occurrence must have one
// pending timer at its original due time, under its own occurrence key and naming that occurrence.
// A spent one must have its ending for that occurrence and no timer, so it cannot deliver again.
export function collectReminderMismatches(
  reminders: readonly ImportedReminder[],
  staged: StagedReminders,
): readonly Mismatch[] {
  const mismatches: Mismatch[] = [];
  const reminderTimers = staged.timers.filter((timer) => timer.topic === 'reminders');

  const timerReminders = reminderTimers.map((timer) => ({
    timer,
    payload: parseTimerPayload(timer.payload),
  }));

  const expectedIDs = new Set(reminders.map((reminder) => reminder.reminderID));

  const pendingCount = reminders.filter(
    (reminder) => reminder.occurrence.kind === 'pending',
  ).length;

  for (const reminderID of staged.stagedReminderIDs) {
    if (!expectedIDs.has(reminderID)) {
      mismatches.push({
        what: `reminder ${reminderID}`,
        detail: 'is staged, and v1 has no such reminder to import',
      });
    }
  }

  for (const entry of timerReminders) {
    if (entry.payload === null) {
      mismatches.push({
        what: `timer ${entry.timer.key}`,
        detail: 'has a payload that names no reminder',
      });
    }
  }

  for (const reminder of reminders) {
    const label = `reminder ${reminder.reminderID}`;
    const events = staged.events.get(reminder.reminderID) ?? [];
    const kinds = events.map((event) => event.kind);
    const expectedKinds = pickExpectedKinds(reminder);
    const [set, ending] = events;

    if (
      kinds.join(',') !== expectedKinds.join(',') ||
      events.some((event) => event.origin !== 'imported')
    ) {
      mismatches.push({
        what: label,
        detail: `has events [${kinds.join(', ')}], expected [${expectedKinds.join(', ')}], all imported`,
      });

      continue;
    }

    const occurrenceID = set?.payload?.['occurrenceID'];

    if (
      set?.payload?.['reminderID'] !== reminder.reminderID ||
      set.payload['text'] !== reminder.text ||
      set.payload['dueAtMs'] !== reminder.dueAtMs ||
      typeof occurrenceID !== 'string'
    ) {
      mismatches.push({
        what: label,
        detail: 'its reminders.set does not hold the v1 text and original due time',
      });

      continue;
    }

    if (ending !== undefined && ending.payload?.['occurrenceID'] !== occurrenceID) {
      mismatches.push({ what: label, detail: `its ${ending.kind} names another occurrence` });
      continue;
    }

    const timers = timerReminders.filter(
      (entry) => entry.payload?.reminderID === reminder.reminderID,
    );

    if (reminder.occurrence.kind === 'pending') {
      const [entry] = timers;

      const isArmed =
        timers.length === 1 &&
        entry?.timer.key === `reminders/${occurrenceID}` &&
        entry.payload?.occurrenceID === occurrenceID &&
        entry.timer.state === 'pending' &&
        entry.timer.due_at_ms === reminder.dueAtMs &&
        entry.timer.next_try_at_ms === reminder.dueAtMs;

      if (!isArmed) {
        mismatches.push({
          what: label,
          detail: `is pending in v1 and needs one pending timer for its occurrence at ${new Date(reminder.dueAtMs).toISOString()}; found ${timers.length}`,
        });
      }
    } else if (timers.length > 0) {
      mismatches.push({
        what: label,
        detail: `is ${reminder.occurrence.kind} in v1 and must have no timer; found ${timers.length}`,
      });
    }
  }

  if (reminderTimers.length !== pendingCount) {
    mismatches.push({
      what: 'scheduling_timers',
      detail: `holds ${reminderTimers.length} reminder timers for ${pendingCount} pending reminders`,
    });
  }

  return mismatches;
}

interface TimerPayload {
  readonly reminderID: string;
  readonly occurrenceID: unknown;
}

// A payload that is not JSON naming a reminder is a mismatch to report, never a crash.
function parseTimerPayload(payload: string | null): TimerPayload | null {
  let parsed: unknown;

  try {
    parsed = payload === null ? null : JSON.parse(payload);
  } catch {
    return null;
  }

  if (typeof parsed !== 'object' || parsed === null || !('reminderID' in parsed)) {
    return null;
  }

  const occurrenceID = 'occurrenceID' in parsed ? parsed.occurrenceID : null;

  return typeof parsed.reminderID === 'string'
    ? { reminderID: parsed.reminderID, occurrenceID }
    : null;
}

function pickExpectedKinds(reminder: ImportedReminder): readonly string[] {
  const kind = reminder.occurrence.kind;

  if (kind === 'pending') {
    return ['reminders.set'];
  }

  return ['reminders.set', kind === 'delivered' ? 'reminders.delivered' : 'reminders.cancelled'];
}
