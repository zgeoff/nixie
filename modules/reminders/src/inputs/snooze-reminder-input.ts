import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { reminderIDField } from './reminder-id-field.ts';

export const snoozeReminderInput = z.strictObject({
  reminderID: reminderIDField,
  untilMs: field
    .time()
    .describe(
      'When the next time comes instead. It must be later than the next time and before the one after it.',
    ),
});
