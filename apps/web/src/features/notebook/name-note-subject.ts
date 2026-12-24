import type { ReadAct, SubjectRef } from '../../system/modules/types.ts';
import { PRIVATE_NOTE_NAME } from './constants.ts';
import { readNoteRefusal } from './read-note-refusal.ts';

// A note that a question or an activity row names, by its title, unless the note is private.
export async function nameNoteSubject(subject: SubjectRef, read: ReadAct): Promise<string | null> {
  try {
    const note = await read('notebook.read', { noteID: subject.id });

    if (note.kind === 'private') {
      return PRIVATE_NOTE_NAME;
    }

    return note.kind === 'note' ? `the note “${note.title}”` : "a note that can't be read";
  } catch (error) {
    if (readNoteRefusal(error) === 'not-found') {
      return null;
    }

    throw error;
  }
}
