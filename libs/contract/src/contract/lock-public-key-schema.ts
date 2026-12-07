import { z } from 'zod';

// The lock public key in the SubjectPublicKeyInfo form, as base64url with no padding
export const lockPublicKeySchema = z.string().regex(/^[A-Za-z0-9_-]{64,1024}$/u);
