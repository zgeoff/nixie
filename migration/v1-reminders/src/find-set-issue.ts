import { UnreadableEventError } from '@heynixie/events';
import type { ReminderSetPayload } from '@heynixie/reminders';
import { parseReminderEvent } from '@heynixie/reminders';

// Why reminders would refuse the event that sets this reminder, or null when it takes it.
export function findSetIssue(payload: ReminderSetPayload): string | null {
  try {
    parseReminderEvent('reminders.set', { ...payload });

    return null;
  } catch (error) {
    if (error instanceof UnreadableEventError) {
      return error.message;
    }

    throw error;
  }
}
