import { z } from 'zod';
import { heldLockCopy } from './held-lock-copy.ts';

const opensSchema = z.object({ lockID: z.string(), sealedKey: z.string() });

// What the browser needs beside a tap that opens something locked, or that changes the lock. A copy
// opens with the key that its passkey derives from the salt, and what it holds opens sealedKey.
export const lockNeeds = z.object({
  salt: z.string(),
  copies: z.array(heldLockCopy).readonly(),

  // null for an act that changes the lock and opens nothing.
  opens: opensSchema.nullable(),
});
