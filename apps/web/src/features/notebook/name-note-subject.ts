import type { ReadAct, SubjectRef } from '../../system/modules/types.ts';
import { readNoteRefusal } from './read-note-refusal.ts';

// A note that a question or an activity row names, by its title.
export async function nameNoteSubject(subject: SubjectRef, read: ReadAct): Promise<string | null> {
  try {
    const note = await read('notebook.read', { noteID: subject.id });

    return `the note “${note.title}”`;
  } catch (error) {
    if (readNoteRefusal(error) === 'not-found') {
      return null;
    }

    throw error;
  }
}
