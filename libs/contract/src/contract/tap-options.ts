import { z } from 'zod';

const credentialSchema = z.object({ id: z.string(), type: z.literal('public-key') });

// What a browser asks a passkey to sign, as WebAuthn's JSON gives it.
export const tapOptions = z.object({
  challenge: z.string(),
  rpId: z.string(),
  timeout: z.int(),
  allowCredentials: z.array(credentialSchema),
  userVerification: z.literal('required'),
});
