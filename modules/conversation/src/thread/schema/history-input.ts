import { z } from 'zod';

export const historyInput = z.object({
  threadID: z
    .string()
    .min(1, { error: 'set threadID to a thread that threads_find lists' })
    .describe('The thread to read, by its ID.'),
  messageID: z.string().optional().describe('One message to read whole.'),
  cursor: z.string().optional().describe('The next value of the page before, for older messages.'),
});

export type HistoryInput = z.infer<typeof historyInput>;
