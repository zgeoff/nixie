import { z } from 'zod';

// What the passkey that allows another gives the new one: the key that it holds, which the browser
// encrypted for the new passkey. nixie can't open it.
export const keyCopy = z.object({
  // Names the key pair that the copy belongs to.
  publicKeyDigest: z.string().min(1).max(200),
  copy: z.string().min(1).max(4096),
});
