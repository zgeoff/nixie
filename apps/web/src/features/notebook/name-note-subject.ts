import { readRefusalKind } from '../../system/act/read-refusal-kind.ts';
import type { ReadAct, SubjectRef } from '../../system/modules/types.ts';

// A note that a question or an activity row names, by its title.
export async function nameNoteSubject(subject: SubjectRef, read: ReadAct): Promise<string | null> {
  try {
    const note = await read('notebook.read', { noteID: subject.id });

    return `the note “${note.title}”`;
  } catch (error) {
    if (readRefusalKind(error) === 'not-found') {
      return null;
    }

    throw error;
  }
}
