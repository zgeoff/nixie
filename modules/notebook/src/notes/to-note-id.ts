import { field } from '@heynixie/kernel';
import type { SubjectID } from '@heynixie/kernel';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';

export const noteIDSchema = field.id(NOTE_SUBJECT_TYPE);

// A note ID from the notebook's own tables, typed as the note subject the output names.
export function toNoteID(id: string): SubjectID<'notebook.note'> {
  return noteIDSchema.parse(id);
}
