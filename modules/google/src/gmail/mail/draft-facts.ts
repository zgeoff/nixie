import { z } from 'zod';

const file = z.object({ name: z.string(), type: z.string(), bytes: z.int() });

// Everything that the card of a draft shows, with its words, because nixie sends the draft as it is.
export const draftFacts = z.object({
  threadGoogleID: z.string().min(1),
  to: z.array(z.string()),
  cc: z.array(z.string()),
  bcc: z.array(z.string()),
  subject: z.string(),
  text: z.string(),
  html: z.string(),
  files: z.array(file),

  // Its words are too long for nixie to keep whole.
  isCut: z.boolean(),
});

export type DraftFacts = z.output<typeof draftFacts>;
