import { z } from 'zod';
import { EDITED_FIELDS } from './content-fields.ts';
import { reminderIDField } from './reminder-id-field.ts';

export const editReminderInput = z.strictObject({ reminderID: reminderIDField, ...EDITED_FIELDS });
