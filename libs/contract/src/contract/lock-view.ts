import { z } from 'zod';
import { heldLockCopy } from './held-lock-copy.ts';

// What the page of the locks shows and works with. Every copy is encrypted.
export const lockView = z.object({
  salt: z.string(),

  // SubjectPublicKeyInfo, in base64url.
  publicKey: z.string(),
  publicKeyDigest: z.string(),
  copies: z.array(heldLockCopy).readonly(),
  recoveryCopy: z.string(),
  recoveryVersion: z.int(),

  // How many secrets are locked.
  locked: z.int(),
});
