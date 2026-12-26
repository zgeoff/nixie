import { z } from 'zod';

// The lock of the browser that asks. Another number means that it changed.
export const sessionLock = z.object({
  isLocked: z.boolean(),
  lockNumber: z.int(),

  // null when the browser never locks itself.
  afterMinutes: z.int().nullable(),

  // On nixie's clock, as nowMs is. null while it is locked, and when it never locks itself.
  locksAtMs: z.number().nullable(),
  nowMs: z.number(),
});
