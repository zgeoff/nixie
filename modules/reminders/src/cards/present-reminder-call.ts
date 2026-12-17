import type { CallCard, CallResult } from '@heynixie/core';
import { match } from 'ts-pattern';
import { parseReminderIDInput } from '../inputs/parse-reminder-id-input.ts';
import { parseRescheduleReminderInput } from '../inputs/parse-reschedule-reminder-input.ts';
import { parseSetReminderInput } from '../inputs/parse-set-reminder-input.ts';
import type { ListRemindersInput, ReminderView } from '../types.ts';

export type ListRemindersAsOwner = (
  operation: 'reminders.list',
  input: ListRemindersInput,
) => Promise<CallResult<ReminderView[]>>;

// A card for a held reminders call, with the reminder's words and its time in UTC; null for a call
// no card describes.
export function presentReminderCall(
  operation: string,
  input: unknown,
  listReminders: ListRemindersAsOwner,
): Promise<CallCard | null> {
  return match(operation)
    .returnType<Promise<CallCard | null>>()
    .with('reminders.set', () => Promise.resolve(presentSet(input)))
    .with('reminders.reschedule', () => presentReschedule(input, listReminders))
    .with('reminders.cancel', 'reminders.forget', (named) =>
      presentEnd(named, input, listReminders),
    )
    .otherwise(() => Promise.resolve(null));
}

function presentSet(input: unknown): CallCard | null {
  const parsed = parseSetReminderInput(input);

  if (parsed.kind === 'invalid') {
    return null;
  }

  return {
    sentence: 'Set a reminder',
    fields: [
      { label: 'Reminder', value: parsed.input.text },
      { label: 'Due', value: new Date(parsed.input.dueAtMs).toISOString() },
    ],
    approveLabel: 'Set reminder',
    drawnFrom: '',
  };
}

async function presentReschedule(
  input: unknown,
  listReminders: ListRemindersAsOwner,
): Promise<CallCard | null> {
  const parsed = parseRescheduleReminderInput(input);

  if (parsed.kind === 'invalid') {
    return null;
  }

  const current = await readReminder(listReminders, parsed.input.reminderID);

  return {
    sentence: 'Move a reminder',
    fields: [
      ...describeReminder(current),
      { label: 'New time', value: new Date(parsed.input.dueAtMs).toISOString() },
    ],
    approveLabel: 'Move reminder',
    drawnFrom: describeState(current),
  };
}

async function readReminder(
  listReminders: ListRemindersAsOwner,
  reminderID: string,
): Promise<ReminderView | null> {
  const listed = await listReminders('reminders.list', { include: 'all' });

  return listed.kind === 'done'
    ? (listed.value.find((reminder) => reminder.reminderID === reminderID) ?? null)
    : null;
}

function describeReminder(reminder: ReminderView | null) {
  return reminder === null
    ? [{ label: 'Reminder', value: 'gone, or not yours to see' }]
    : [
        { label: 'Reminder', value: reminder.text },
        { label: 'Due', value: new Date(reminder.dueAtMs).toISOString() },
      ];
}

function describeState(reminder: ReminderView | null): string {
  return reminder === null ? 'gone' : `${reminder.state} at ${reminder.dueAtMs}`;
}

async function presentEnd(
  operation: 'reminders.cancel' | 'reminders.forget',
  input: unknown,
  listReminders: ListRemindersAsOwner,
): Promise<CallCard | null> {
  const parsed = parseReminderIDInput(input);

  if (parsed.kind === 'invalid') {
    return null;
  }

  const current = await readReminder(listReminders, parsed.input.reminderID);

  const verb = operation === 'reminders.cancel' ? 'Cancel' : 'Forget';

  return {
    sentence: `${verb} a reminder`,
    fields: describeReminder(current),
    approveLabel: `${verb} reminder`,
    drawnFrom: describeState(current),
  };
}
