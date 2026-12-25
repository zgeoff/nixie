import { z } from 'zod';
import { noteFields } from './note-fields.ts';

export const noteInput = z.strictObject({ noteID: noteFields.noteID });

export type NoteInput = z.infer<typeof noteInput>;
