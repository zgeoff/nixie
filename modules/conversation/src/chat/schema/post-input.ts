import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { pastedSpansSchema } from './pasted-spans-schema.ts';

const TEXT_ISSUE = 'set text to the words of the message';
const MAX_TEXT_LENGTH = 100_000;

const ZONE_ISSUE =
  'set zone to a time zone name of 100 characters at most, such as Europe/Lisbon, or leave it out';

// What a message from the user's page holds, each field as the operations that post one take it.
export const postInput = z.object({
  // Blank only beside a file, which the operation checks.
  text: z.string({ error: TEXT_ISSUE }).max(MAX_TEXT_LENGTH, {
    error: `set text to ${MAX_TEXT_LENGTH.toLocaleString('en')} characters at most`,
  }),

  // The parts of the text that the user pasted or dropped. When they can't be placed in it, in order
  // and apart, all of the text counts as typed, as in a page that can't place an edit.
  pasted: pastedSpansSchema.optional(),

  // The time zone of the device the message was written on. A zone nixie doesn't know is stored as
  // it came, so whatever reads it checks it.
  zone: z
    .string({ error: ZONE_ISSUE })
    .max(100, { error: ZONE_ISSUE })
    .refine((zone) => zone.trim() !== '', { error: ZONE_ISSUE })
    .optional(),

  // When its writer sent the message, by the device's clock, which can be long before it arrives.
  writtenAtMs: field.time().optional(),
});
