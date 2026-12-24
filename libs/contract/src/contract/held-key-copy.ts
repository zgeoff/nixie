import { z } from 'zod';

// A copy that nixie holds for a passkey.
export const heldKeyCopy = z.object({ passkeyID: z.string(), copy: z.string() });
