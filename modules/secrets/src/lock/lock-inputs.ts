import { z } from 'zod';

const LONGEST_COPY = 4096;

// The private half under a key that nixie never has: a 12-byte IV, then the AES-GCM ciphertext and
// tag, as base64url. nixie can't open one, so this is all that it can check.
const lockCopy = z.string().regex(new RegExp(`^[A-Za-z0-9_-]{64,${LONGEST_COPY}}$`, 'u'));
const id = z.string().min(1).max(200);

export const lockInputs = {
  setUp: z.object({
    // SubjectPublicKeyInfo, as base64url
    publicKey: z.string().min(64).max(1024),
    passkeyID: id,
    copy: lockCopy,
    recoveryCopy: lockCopy,
  }),
  addCopy: z.object({ publicKeyDigest: id, passkeyID: id, copy: lockCopy }),
  replaceRecoveryCopy: z.object({
    publicKeyDigest: id,
    replaces: z.int().positive(),
    recoveryCopy: lockCopy,
  }),
  reveal: z.object({ ref: z.string().min(1).max(500) }),
};
