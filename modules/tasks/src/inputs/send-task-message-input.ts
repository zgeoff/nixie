import { meaning } from '@heynixie/kernel';
import { z } from 'zod';
import { CONVERSATION_ID } from '../constants.ts';
import { messageTextField } from './message-text-field.ts';
import { wakeField } from './wake-field.ts';

// A task's message. The sender is the task the call's cause names, so no task speaks as another.
// The main thread is a literal beside the task ID, so a surface that maps each task ID from its
// short form passes the literal through untouched.
export const sendTaskMessageInput = z.object({
  to: z
    .union([z.literal(CONVERSATION_ID), meaning.id('tasks.task')])
    .describe('The ID of the task the message is for, or conversation for the main thread.'),
  text: messageTextField,
  wake: wakeField.optional(),
});
