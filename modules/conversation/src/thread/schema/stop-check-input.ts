import { z } from 'zod';

export const stopCheckInput = z.object({
  threadID: z.string().min(1, { error: 'set threadID to the thread of the check' }),
  messageID: z.string().min(1, { error: 'set messageID to the message that started the check' }),
});
