import { field } from '@heynixie/kernel';
import { z } from 'zod';

export const lockViewOutput = z.object({
  isLocked: z.boolean(),

  // Names this lock in an unlock. Any change of the lock gives it the next number.
  lockNumber: z.int(),

  // null when the browser never locks itself.
  afterMinutes: z.int().nullable(),

  // null while it is locked, and when it never locks itself.
  locksAtMs: field.time().nullable(),
  nowMs: field.time(),
});
