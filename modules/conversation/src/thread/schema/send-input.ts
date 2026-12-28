import { z } from 'zod';
import { POST_FIELDS } from './post-fields.ts';

export const sendInput = z
  .object({
    threadID: z
      .string()
      .min(1, { error: 'set threadID to a thread that threads_find lists' })
      .describe('The thread to write in, by its ID.'),
    ...POST_FIELDS,
    message: POST_FIELDS.message.describe('What to say there.'),
    replyTo: z
      .string()
      .optional()
      .describe('The messageID you answer, to send to whoever wrote it.'),
    wait: z
      .boolean()
      .optional()
      .describe(
        'true when your check needs a reply before it can finish. End your turn: you hear at the next message back or when the other work ends.',
      ),
  })
  .refine((asked) => asked.message.trim() !== '' || (asked.files ?? []).length > 0, {
    error: 'set message to the words of the message',
    path: ['message'],
  });

export type SendInput = z.infer<typeof sendInput>;
