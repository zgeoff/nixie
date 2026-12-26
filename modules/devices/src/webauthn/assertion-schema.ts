import { z } from 'zod';
import { encodedText } from './encoded-text.ts';

// What a browser sends for a tap, with only the fields that the check reads.
export const assertionSchema = z.object({
  id: encodedText,
  rawId: encodedText,
  type: z.literal('public-key'),
  response: z.object({
    clientDataJSON: encodedText,
    authenticatorData: encodedText,
    signature: encodedText,
  }),
});

export type Assertion = z.output<typeof assertionSchema>;
