import { z } from 'zod';

const credentialSchema = z.object({ id: z.string(), type: z.literal('public-key') });
const algorithmSchema = z.object({ alg: z.int(), type: z.literal('public-key') });
const saltSchema = z.object({ first: z.string() });
const prfSchema = z.object({ eval: saltSchema.exactOptional() });

// What a browser makes a new passkey from, as WebAuthn's JSON gives it.
export const passkeyOptions = z.object({
  challenge: z.string(),
  rp: z.object({ id: z.string(), name: z.string() }),
  user: z.object({ id: z.string(), name: z.string(), displayName: z.string() }),
  pubKeyCredParams: z.array(algorithmSchema),
  timeout: z.int(),
  excludeCredentials: z.array(credentialSchema),
  authenticatorSelection: z.object({
    residentKey: z.literal('required'),
    requireResidentKey: z.literal(true),
    userVerification: z.literal('required'),
  }),
  attestation: z.literal('none'),

  // The new passkey can derive a key later only when it is made with this.
  extensions: z.object({ prf: prfSchema }),
});
