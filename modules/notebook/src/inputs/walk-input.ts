import { z } from 'zod';
import { noteFields } from './note-fields.ts';

export const walkInput = z.strictObject({
  noteID: noteFields.noteID,
  hops: z
    .int()
    .min(1)
    .max(3)
    .optional()
    .describe('How many links away to go, from 1 to 3. Leave it out for 1.'),
  types: z
    .array(noteFields.linkType)
    .min(1)
    .optional()
    .describe(
      'The link types to follow, such as ["cites", "disputes"]. Leave it out to follow every type.',
    ),
});

export type WalkInput = z.infer<typeof walkInput>;
