import type { Impact } from '@heynixie/kernel';
import type { ReminderEventKind } from './types.ts';

export const REMINDER_EVENT_KINDS = [
  'reminders.set',
  'reminders.rescheduled',
  'reminders.waiting',
  'reminders.delivery-failed',
  'reminders.delivered',
  'reminders.cancelled',
] as const satisfies readonly ReminderEventKind[];

export const REMINDER_SUBJECT_TYPE = 'reminders.reminder';
export const REMINDER_TIMER_TOPIC = 'reminders';
export const OPEN_STATES = ['scheduled', 'waiting', 'failing'] as const;

// Reminders stay inside nixie: a delivery goes into the conversation, never out.
export const CHANGES_REMINDER: Impact = {
  changesData: true,
  undoable: true,
  destinations: [],
  widensAccess: false,
};

export const READS_REMINDERS: Impact = { ...CHANGES_REMINDER, changesData: false };
export const ERASES_REMINDER: Impact = { ...CHANGES_REMINDER, undoable: false };
