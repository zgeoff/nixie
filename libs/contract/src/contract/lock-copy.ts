import { z } from 'zod';

// The key that opens your locks, which the browser encrypted for one passkey. nixie can't open it.
export const lockCopy = z.object({
  // Names the key pair that the copy belongs to.
  publicKeyDigest: z.string().min(1).max(200),
  copy: z.string().min(1).max(4096),
});
