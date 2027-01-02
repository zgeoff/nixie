import { z } from 'zod';

// What nixie keeps of a file that it showed, for the cards and the checks of a change.
export const fileFacts = z.object({
  name: z.string(),
  mimeType: z.string(),
  isShared: z.boolean(),
  isTrashed: z.boolean(),
});

export type FileFacts = z.infer<typeof fileFacts>;
