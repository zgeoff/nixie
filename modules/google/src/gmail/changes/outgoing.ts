import { z } from 'zod';

const answered = z.object({
  itemID: z.string(),
  googleID: z.string(),
  isReplyAll: z.boolean(),
});

const draft = z.object({
  itemID: z.string(),
  googleID: z.string(),

  // What the draft was when its card was drawn.
  digest: z.string(),
});

// A mail that is ready to go or to be written as a draft, with each address in its one form.
export const outgoing = z.object({
  accountID: z.string(),
  from: z.string(),
  to: z.array(z.string()),
  cc: z.array(z.string()),
  bcc: z.array(z.string()),
  subject: z.string(),
  text: z.string(),
  html: z.string().nullable(),

  // nixie's own files, by their IDs.
  files: z.array(z.string()),

  // Google's thread that it joins, or null for one of its own.
  threadGoogleID: z.string().nullable(),

  // The mail that it answers, and the draft that it is, or null.
  answered: answered.nullable(),
  draft: draft.nullable(),
});

export type Outgoing = z.output<typeof outgoing>;
