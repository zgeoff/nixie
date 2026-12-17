import { z } from 'zod';
import { messageTextField } from './message-text-field.ts';
import { taskIDField } from './task-id-field.ts';
import { wakeField } from './wake-field.ts';

export const messageTaskInput = z.object({
  to: taskIDField,
  text: messageTextField,
  wake: wakeField.optional(),
});
