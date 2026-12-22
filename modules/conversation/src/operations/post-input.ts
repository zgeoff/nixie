import { field } from '@heynixie/kernel';
import { z } from 'zod';

const TEXT_ISSUE = 'set text to the words of the message';
const KEY_ISSUE = 'set key to a string that names this one message, or leave it out';

export const FILES_ISSUE = 'name each file once';

const ZONE_ISSUE =
  'set zone to a time zone name of 100 characters at most, such as Europe/Lisbon, or leave it out';

export const postInput = z.object(
  {
    text: z
      .string({ error: TEXT_ISSUE })
      .refine((text) => text.trim() !== '', { error: TEXT_ISSUE }),

    // Names this one message for its author, such as a client's message ID, so a retry posts once.
    key: z.string({ error: KEY_ISSUE }).min(1, { error: KEY_ISSUE }).optional(),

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
// its kind than a message takes.
export const postRefusal = z.object({
  kind: z.enum(['no-file', 'too-many-files']),
  fileID: z.string(),
});

// repeat is set only when the key was used before: same-text answers the first message, and
// other-text answers it too but means the caller reused the key for other words or other files,
// which posts nothing.
export const postOutput = z.object({
  messageID: z.string(),
  repeat: z.enum(['same-text', 'other-text']).optional(),
});

export type PostOutput = z.infer<typeof postOutput>;
