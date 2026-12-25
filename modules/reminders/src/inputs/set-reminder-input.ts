import { z } from 'zod';
import { CONTENT_FIELDS } from './content-fields.ts';

export const setReminderInput = z.strictObject(CONTENT_FIELDS);
