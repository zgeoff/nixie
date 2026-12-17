import { z } from 'zod';
import { newDueAtMsField } from './due-at-ms-field.ts';
import { reminderIDField } from './reminder-id-field.ts';

export const rescheduleReminderInput = z.strictObject(
  { reminderID: reminderIDField, dueAtMs: newDueAtMsField },
  {
    error: (issue) =>
      issue.code === 'unrecognized_keys'
        ? `remove ${issue.keys.join(', ')}; send only reminderID and dueAtMs`
        : undefined,
  },
);
