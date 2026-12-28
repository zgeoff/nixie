import { z } from 'zod';

export const stopCheckInput = z.object({
  threadID: z
    .string()
    .min(1, { error: 'set threadID to the thread of the check' })
    .describe('The thread that the check runs in.'),
  messageID: z
    .string()
    .min(1, { error: 'set messageID to the message that started the check' })
    .describe('The message that started the check, which is its startMessageID.'),
});

export type StopCheckInput = z.infer<typeof stopCheckInput>;
