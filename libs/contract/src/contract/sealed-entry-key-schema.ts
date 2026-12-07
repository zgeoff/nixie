import { z } from 'zod';

// An entry key sealed to the lock public key: the 384 bytes of an RSA-OAEP ciphertext under a key of
// 3072 bits, as base64url with no padding. Only the lock private key opens it.
export const sealedEntryKeySchema = z.string().regex(/^[A-Za-z0-9_-]{512}$/u);
