import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { CONVERSATION_ID } from '../constants.ts';
import { messageTextField } from './message-text-field.ts';
import { wakeField } from './wake-field.ts';

// A task's message. The sender is the task the call's cause names, so no task speaks as another.
// The main thread is a literal beside the task ID, so a surface that maps each task ID from its
// short form passes the literal through untouched.
export const sendTaskMessageInput = z.object({
  to: z
    .union([z.literal(CONVERSATION_ID), field.id('tasks.task')])
    .describe(
      'The ID of the task, or conversation for the chat with {{ owner.name }}. To answer a message, send it to its sender.',
    ),
  text: messageTextField,
  asks: z
    .literal(true)
    .exactOptional()
    .describe(
      'true when you need an answer to go on. You then wait, with no turn, until the receiver or {{ owner.name }} writes to you. It always wakes the receiver.',
    ),
  wake: wakeField
    .optional()
    .describe(
      "false leaves the message for the receiver's next turn. Leave it out to wake the receiver.",
    ),
});
