import { z } from 'zod';

// The PRF output that a passkey's assertion returned, with the credential that returned it. The
// server checks the credential against the assertion it rides beside, and uses the output for one
// call. The web client drops it once the request returns.
export const prfUnlockSchema = z.object({
  credentialID: z.string().min(1).max(2048),
  output: z.string().min(1).max(512),
});

export type PRFUnlock = z.output<typeof prfUnlockSchema>;
