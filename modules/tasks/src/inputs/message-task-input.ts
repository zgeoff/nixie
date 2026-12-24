import { z } from 'zod';
import { messageTextField } from './message-text-field.ts';
import { taskIDField } from './task-id-field.ts';
import { wakeField } from './wake-field.ts';

export const messageTaskInput = z.object({
  to: taskIDField,
  text: messageTextField,
  wake: wakeField.optional(),

  // A zone nixie doesn't know is stored as it came, so whatever reads it checks it.
  zone: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .describe('The time zone of the device the message was written on. Leave it out.')
    .optional(),
});
