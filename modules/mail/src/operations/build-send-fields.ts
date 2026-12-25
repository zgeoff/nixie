import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { formatLength } from './format-length.ts';
import { parseReplyWake } from './parse-reply-wake.ts';

const MOST_TEXT_CHARS = 100_000;

// The fields that a new mail and an answer share. replyExpiryMs is how long an answer wakes the sender
// who names no time.
export function buildSendFields(replyExpiryMs: number) {
  return {
    text: z
      .string()
      .regex(/\S/u, 'write the words to send')
      .max(MOST_TEXT_CHARS)
      .describe('The plain text of the mail, up to 100,000 characters.'),
    files: z
      .array(field.file())
      .max(10)
      .exactOptional()
      .describe('The IDs of up to 10 files to attach, up to 25 MiB together.'),
    replyWake: z
      .string()
      .refine((text) => text === 'off' || parseReplyWake(text) !== null, {
        error: 'write a length from 1m to 3650d, such as 12h, or off',
      })
      .exactOptional()
      .describe(
        `How long an answer to this mail wakes you, from 1m to 3650d, such as 12h, or off for not at all. Leave it out for ${formatLength(replyExpiryMs)}.`,
      ),
  };
}
