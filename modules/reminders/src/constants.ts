import type { Impact } from '@heynixie/kernel';
import type { ReminderEventKind } from './types.ts';

export const REMINDER_EVENT_KINDS = [
  'reminders.set',
  'reminders.edited',
  'reminders.delivered',
  'reminders.cancelled',
  'reminders.held',
  'reminders.destination-imported',
] as const satisfies readonly ReminderEventKind[];

export const REMINDER_SUBJECT_TYPE = 'reminders.reminder';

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
