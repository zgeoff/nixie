import { z } from 'zod';
import { buildFileIDField } from './build-file-id-field.ts';

export const sendFileInput = z.strictObject(
  {
    file: buildFileIDField("The file's ID from a code_run result, such as fil_3k9a."),
    caption: z
      .string({ error: 'set caption to plain text of up to 1000 characters' })
      .min(1, { error: 'set caption to plain text of up to 1000 characters' })
      .max(1000, { error: 'set caption to plain text of up to 1000 characters' })
      .optional()
      .describe(
        'Plain text that shows under the file, such as "The chart for March". Leave it out for none.',
      ),
  },
  { error: "send { file, caption? } with a file's ID" },
);
