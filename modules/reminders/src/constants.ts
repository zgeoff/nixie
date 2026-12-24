import type { Impact } from '@heynixie/kernel';
import type { ReminderEventKind } from './types.ts';

export const REMINDER_EVENT_KINDS = [
  'reminders.set',
  'reminders.rescheduled',
  'reminders.delivered',
  'reminders.cancelled',
] as const satisfies readonly ReminderEventKind[];

export const REMINDER_SUBJECT_TYPE = 'reminders.reminder';

// The timers service keeps each key under the name of the feature that set it. The import writes
// the same key.
export const REMINDER_TIMER_TOPIC = 'reminders';

// Reminders stay inside nixie: a delivery goes into the conversation, never out.
export const CHANGES_REMINDER: Impact = {
  changesData: true,
  undoable: true,
  destinations: [],
  widensAccess: false,
};

export const READS_REMINDERS: Impact = { ...CHANGES_REMINDER, changesData: false };
export const CANCELS_REMINDER: Impact = { ...CHANGES_REMINDER, undoable: false };
export const ERASES_REMINDER: Impact = { ...CHANGES_REMINDER, undoable: false };

// The refusal holds the time now beside it.
export const IN_THE_PAST_TEXT = 'That time has already passed. Pick a time in the future.';
