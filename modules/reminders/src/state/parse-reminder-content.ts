import type { PayloadOpened } from '@heynixie/kernel';
import type { ReminderContent } from '../types.ts';
import { parseReminderEvent } from './parse-reminder-event.ts';

// A reminder's words and time from its opened event, or null when they can't be read.
export function parseReminderContent(opened: PayloadOpened | undefined): ReminderContent | null {
  if (opened?.kind !== 'present') {
    return null;
  }

  try {
    // A set and an edit hold the same.
    const event = parseReminderEvent('reminders.edited', opened.payload);

    return event.kind === 'reminders.edited' ? event.payload : null;
  } catch {
    return null;
  }
}
