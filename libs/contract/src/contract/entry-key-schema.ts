import { z } from 'zod';

// An entry key that the web client opened: the 32 raw bytes of an AES-256-GCM key, as base64url with
// no padding. The server uses it for the one call and never stores it.
export const entryKeySchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/u);
