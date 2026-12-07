import { z } from 'zod';

// An entry key that the web client opened: the 32 raw bytes of an AES-256-GCM key, as base64url with
// no padding. The contract takes any text, because the server judges a key only after the call's
// assertion and binding passed, and refuses KEY_MISMATCH for text that is no such key.
export const entryKeySchema = z.string();
