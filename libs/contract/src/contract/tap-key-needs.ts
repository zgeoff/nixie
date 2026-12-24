import { z } from 'zod';
import { heldKeyCopy } from './held-key-copy.ts';

const opensSchema = z.object({ keyID: z.string(), sealedKey: z.string() });

// What the browser needs for the key that goes with a tap. A copy opens with the key that its passkey
// derives from the salt, and what it holds opens sealedKey.
export const tapKeyNeeds = z.object({
  salt: z.string(),
  copies: z.array(heldKeyCopy).readonly(),

  // Left out where the tap takes the copies alone, and no key goes with it.
  opens: opensSchema.optional(),
});
