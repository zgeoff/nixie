import { z } from 'zod';

// The PRF output that a passkey's assertion returned, with the credential that returned it. The
// output is the 32 bytes of a passkey's PRF as base64url, padded or not: a shorter one makes a
// wrapping key with too few values.
export const prfUnlockSchema = z.object({
  credentialID: z.string().min(1).max(2048),
  output: z.string().regex(/^[A-Za-z0-9_-]{43}=?$/u),
});

export type PRFUnlock = z.output<typeof prfUnlockSchema>;
