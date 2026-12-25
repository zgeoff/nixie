import { z } from 'zod';
import { noteFields } from './note-fields.ts';

export const openPrivateInput = z.strictObject({
  noteID: noteFields.noteID,
  version: z.int().min(1).optional(),
});

export type OpenPrivateInput = z.infer<typeof openPrivateInput>;
