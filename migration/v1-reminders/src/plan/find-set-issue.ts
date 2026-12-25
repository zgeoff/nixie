import { UnreadableEventError } from '@heynixie/events';
import type { ReminderContent } from '@heynixie/reminders';
import { parseReminderEvent, toStoredContent } from '@heynixie/reminders';

// Why reminders would refuse the event that sets this reminder, or null when it takes it.
export function findSetIssue(content: ReminderContent): string | null {
  try {
    parseReminderEvent('reminders.set', toStoredContent(content));

    return null;
  } catch (error) {
    if (error instanceof UnreadableEventError) {
      return error.message;
    }

    throw error;
  }
}
