import { z } from 'zod';
import { pastedSpansSchema } from '../../chat/schema/pasted-spans-schema.ts';

const MAX_TEXT_LENGTH = 100_000;
const MESSAGE_ISSUE = 'set message to the words of the message';
const ZONE_ISSUE = 'set zone to a time zone name, such as Europe/Lisbon, or leave it out';

// The words of one post. Files are checked as each is given to the thread, so one that can't be
// given is a refusal that names it.
export const POST_FIELDS = {
  message: z
    .string({ error: MESSAGE_ISSUE })
    .max(MAX_TEXT_LENGTH, { error: 'set message to 100,000 characters at most' }),
  files: z
    .array(z.string())
    .refine((files) => new Set(files).size === files.length, { error: 'name each file once' })
    .optional()
    .describe('IDs of files to send with the message.'),
  pasted: pastedSpansSchema.optional().describe('Leave this out.'),
  zone: z
    .string({ error: ZONE_ISSUE })
    .max(100, { error: ZONE_ISSUE })
    .optional()
    .describe('Leave this out.'),

  // When the user sent it, by their device's clock. The client alone sets it, so it asks the model
  // for no time.
  writtenAtMs: z.int().optional().describe('Leave this out.'),
} as const;
