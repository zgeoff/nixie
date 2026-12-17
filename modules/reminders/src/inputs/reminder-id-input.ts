import { z } from 'zod';
import { reminderIDField } from './reminder-id-field.ts';

export const reminderIDInput = z.strictObject(
  { reminderID: reminderIDField },
  {
    error: (issue) =>
      issue.code === 'unrecognized_keys'
        ? `remove ${issue.keys.join(', ')}; send only reminderID`
        : undefined,
  },
);
