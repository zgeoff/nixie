import { z } from 'zod';
import { encodedText } from './encoded-text.ts';

// What a browser sends for a new passkey, with only the fields that the check reads.
export const registrationSchema = z.object({
  id: encodedText,
  rawId: encodedText,
  type: z.literal('public-key'),
  response: z.object({ clientDataJSON: encodedText, attestationObject: encodedText }),
});

export type Registration = z.output<typeof registrationSchema>;
