import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { agentLeftRefusal } from './agent-left-refusal.ts';
import { pastedSpansSchema } from './pasted-spans-schema.ts';

export const TEXT_ISSUE = 'set text to the words of the message';
export const FILES_ISSUE = 'name each file once';
const MAX_TEXT_LENGTH = 100_000;

const ZONE_ISSUE =
  'set zone to a time zone name of 100 characters at most, such as Europe/Lisbon, or leave it out';

export const postInput = z.object(
  {
    // Blank only beside a file, which the operation checks.
    text: z.string({ error: TEXT_ISSUE }).max(MAX_TEXT_LENGTH, {
      error: `set text to ${MAX_TEXT_LENGTH.toLocaleString('en')} characters at most`,
    }),

    // The parts of the text that the user pasted or dropped. When they can't be placed in it, in order
    // and apart, all of the text counts as typed, as in a page that can't place an edit.
    pasted: pastedSpansSchema.optional(),

    // Files the message holds, such as pictures the user just uploaded. Each counts against the
    // limit of its kind once, so it is named once.
    files: z
      .array(field.file())
      .refine((files) => new Set(files).size === files.length, { error: FILES_ISSUE })
      .optional(),

    // The time zone of the device the message was written on. A zone nixie doesn't know is stored as
    // it came, so whatever reads it checks it.
    zone: z
      .string({ error: ZONE_ISSUE })
      .max(100, { error: ZONE_ISSUE })
      .refine((zone) => zone.trim() !== '', { error: ZONE_ISSUE })
      .optional(),

    // When its writer sent the message, by the device's clock, which can be long before it arrives.
    writtenAtMs: field.time().optional(),
  },
  { error: TEXT_ISSUE },
);

// The first file that kept the message from posting: one the poster may not open, or one more of
// its kind than a message takes. Or no agent is left to read the message.
export const postRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.enum(['no-file', 'too-many-files']), fileID: z.string() }),
  agentLeftRefusal,
]);

export const postOutput = z.object({ messageID: z.string() });

export type PostOutput = z.infer<typeof postOutput>;
