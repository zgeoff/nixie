import type { ForgetDescription, ReadAct, SubjectRef } from '../../system/modules/types.ts';
import { PRIVATE_NOTE_NAME } from './constants.ts';

// The notes that link to what you forget, which keep a link that reads as gone. A private note stays
// unnamed. nixie lists none for a private note.
export async function describeNoteLinks(
  subject: SubjectRef,
  read: ReadAct,
): Promise<ForgetDescription<'notebook'> | null> {
  const linking = await read('notebook.list-linking', {
    subject: { type: subject.type, id: subject.id },
  });

  const items = linking.notes.map((note) => {
    if (note.kind === 'private') {
      return PRIVATE_NOTE_NAME;
    }

    return note.title ?? "a note that can't be read";
  });

  if (items.length === 0) {
    return null;
  }

  const sentence =
    items.length === 1
      ? '1 note links to it. Its link stays, and reads as gone:'
      : `${String(items.length)} notes link to it. Their links stay, and read as gone:`;

  return { lines: [{ sentence, items }] };
}
