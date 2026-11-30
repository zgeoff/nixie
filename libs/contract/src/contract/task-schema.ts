import { z } from 'zod';

export const taskSchema = z.object({
  cause: z.string().optional(),
  error: z.string().optional(),
  errorLimit: z.int().positive().optional(),
  errors: z.int().positive().optional(),
  isWaitingForRetry: z.boolean().optional(),
  readCursor: z.int().nonnegative().optional(),
  reason: z.string().optional(),
  retryAt: z.date().optional(),
  stepKey: z.string().optional(),
  taskID: z.string(),
});
