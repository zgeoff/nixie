import type { SubjectID } from '@heynixie/kernel';
import { noteIDSchema } from './note-view-schema.ts';

// A note ID from the notebook's own tables, typed as the note subject the output names.
export function toNoteID(id: string): SubjectID<'notebook.note'> {
  return noteIDSchema.parse(id);
}
