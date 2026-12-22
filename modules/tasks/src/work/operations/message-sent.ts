import { z } from 'zod';

export const messageSent = z.object({
  kind: z.literal('sent'),
  messageID: z.string(),
  woke: z.boolean(),

  // Why it woke nobody, when that was not asked for.
  note: z.string().nullable(),
});

export type MessageSent = z.infer<typeof messageSent>;
