import { z } from 'zod';

// What nixie keeps of a file that it showed, for the cards and the checks of a change.
export const fileFacts = z.object({
  name: z.string(),
  mimeType: z.string(),

  // Google's ID of the folder that it is in, or null when Google names none.
  folder: z.string().nullable(),
  isShared: z.boolean(),
  isOwned: z.boolean(),
  isInMyDrive: z.boolean(),
  isTrashed: z.boolean(),
  canTrash: z.boolean(),
});

export type FileFacts = z.infer<typeof fileFacts>;
