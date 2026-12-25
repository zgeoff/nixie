import { z } from 'zod';

// What a card and a reply need of a mail that nixie showed, as its headers say it.
export const mailFacts = z.object({
  threadGoogleID: z.string().min(1),

  // The Message-ID, and those that the mail answers, the nearest first. None has angle brackets.
  headerID: z.string().nullable(),
  references: z.array(z.string()),

  // The sender with their name.
  from: z.string(),

  // Addresses alone.
  fromAddress: z.string(),
  replyTo: z.array(z.string()),
  to: z.array(z.string()),
  cc: z.array(z.string()),
  subject: z.string(),
  atMs: z.int(),
});

export type MailFacts = z.output<typeof mailFacts>;
