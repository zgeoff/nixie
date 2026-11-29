import { z } from 'zod';

export const restoreCheckRequestSchema = z
  .strictObject({
    format: z.literal(1),
    requestedAt: z.int().nonnegative(),
  })
  .readonly();

export type RestoreCheckRequest = z.infer<typeof restoreCheckRequestSchema>;
