import { field } from '@heynixie/kernel';
import { z } from 'zod';

export const sendFileInput = z.strictObject(
  {
    file: field
      .file()
      .describe(
        "A file's ID from a code_run result or a message in this conversation, such as fle_3k9a.",
      ),
    caption: z
      .string({ error: 'set caption to plain text of up to 1000 characters' })
      .min(1, { error: 'set caption to plain text of up to 1000 characters' })
      .max(1000, { error: 'set caption to plain text of up to 1000 characters' })
      .optional()
      .describe(
        'Plain text that shows under the file, such as "The chart for March". Leave it out for no caption.',
      ),
  },
  { error: "send { file, caption? } with a file's ID" },
);
