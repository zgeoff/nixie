import { field } from '@heynixie/kernel';
import { z } from 'zod';

export const sendFileInput = z.strictObject(
  {
    fileID: field
      .file()
      .describe("The file's ID, as a message or a tool's result shows it, such as fle_3k9a."),
    caption: z
      .string({ error: 'set caption to plain text of up to 1000 characters' })
      .min(1, { error: 'set caption to plain text of up to 1000 characters' })
      .max(1000, { error: 'set caption to plain text of up to 1000 characters' })
      .optional()
      .describe(
        'Plain text under the file, up to 1,000 characters, such as "The chart for March". Leave it out for no caption.',
      ),
  },
  { error: "send { fileID, caption? } with a file's ID" },
);
