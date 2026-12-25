import type { Impact } from '@heynixie/kernel';
import type { ReminderEventKind } from './types.ts';

export const REMINDER_EVENT_KINDS = [
  'reminders.set',
  'reminders.edited',
  'reminders.delivered',
  'reminders.cancelled',
] as const satisfies readonly ReminderEventKind[];

export const REMINDER_SUBJECT_TYPE = 'reminders.reminder';

// The timers service keeps each key under the name of the feature that set it. The import writes
// the same key.
export const REMINDER_TIMER_TOPIC = 'reminders';

// The least time between two times of a repeat, in minutes, for an app that sets no other.
export const DEFAULT_MIN_GAP_MINUTES = 15;

// How many of the next times a result reads back, and how many of the last ones a reminder keeps.
export const SHOWN_TIMES = 3;

// Reminders stay inside nixie: a delivery goes into the conversation, never out.
export const CHANGES_REMINDER: Impact = {
  changesData: true,
  undoable: true,
  destinations: [],
  widensAccess: false,
};

export const READS_REMINDERS: Impact = { ...CHANGES_REMINDER, changesData: false };

// No operation brings back a cancelled reminder, a time that was dropped or moved, or a forgotten one.
export const ENDS_REMINDER: Impact = { ...CHANGES_REMINDER, undoable: false };
