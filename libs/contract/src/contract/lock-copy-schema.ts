import { z } from 'zod';

// The lock private key as the web client wrapped it: a 12-byte IV, then the ciphertext and its tag,
// as base64url with no padding. The server stores it and never opens it. The bounds fit the private
// key of the lock key pair and little more.
export const lockCopySchema = z.string().regex(/^[A-Za-z0-9_-]{64,4096}$/u);
