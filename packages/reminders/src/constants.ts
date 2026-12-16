import type { ReminderEventKind } from './types.ts';

export const REMINDER_EVENT_KINDS = [
  'reminders.set',
  'reminders.rescheduled',
  'reminders.waiting',
  'reminders.delivery-failed',
  'reminders.delivered',
  'reminders.cancelled',
] as const satisfies readonly ReminderEventKind[];

export const REMINDER_SUBJECT_TYPE = 'reminder';
export const REMINDER_TIMER_TOPIC = 'reminders';
export const MAX_TEXT_LENGTH = 2000;

// Scheduling records each timer's events under this subject type, keyed by the timer key.
export const TIMER_SUBJECT_TYPE = 'timer';
