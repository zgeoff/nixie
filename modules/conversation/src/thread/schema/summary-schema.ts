import { z } from 'zod';

export const originSchema = z.object({ threadID: z.string(), messageID: z.string() });

export const summarySchema = z.object({
  threadID: z.string(),
  subject: z.string(),
  state: z.enum(['idle', 'active', 'waiting', 'finished', 'failed', 'stopped']),

  // While the check can be stopped.
  startMessageID: z.string().exactOptional(),

  // The final reply, when the reader may see it.
  messageID: z.string().exactOptional(),

  // Only the user sees where a thread was started from.
  origin: originSchema.exactOptional(),
});

export type ThreadSummary = z.infer<typeof summarySchema>;
