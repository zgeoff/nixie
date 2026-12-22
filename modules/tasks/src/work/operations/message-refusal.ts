import { z } from 'zod';

export const messageRefusal = z.object({
  kind: z.enum(['self', 'not-found', 'ended', 'resting', 'sender-ended']),
  sentence: z.string(),
});

export type MessageRefusal = z.infer<typeof messageRefusal>;
