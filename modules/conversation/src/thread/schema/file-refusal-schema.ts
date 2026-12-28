import { z } from 'zod';

// The first file that kept a post from going: one the poster may not open, or one more of its kind
// than a message takes.
export const fileRefusalSchema = z.object({
  kind: z.enum(['no-file', 'too-many-files']),
  fileID: z.string(),
});
