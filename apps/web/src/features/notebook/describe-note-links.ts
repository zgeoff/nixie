import type { ForgetDescription, ReadAct, SubjectRef } from '../../system/modules/types.ts';

// The notes that link to a note you forget, which lose only the link. One the assistant marked
// private stays unnamed.
export async function describeNoteLinks(
  subject: SubjectRef,
  read: ReadAct,
): Promise<ForgetDescription<'notebook'> | null> {
  if (subject.type !== 'notebook.note') {
    return null;
  }

  const found = await read('notebook.read', { noteID: subject.id });

  const linkedFrom =
    found.kind === 'found' && found.note.state !== 'forgotten' ? found.note.linkedFrom : [];

  const noteIDs = [...new Set(linkedFrom.map((link) => link.fromNoteID))];

  const titles = await Promise.all(noteIDs.map((noteID) => readTitle(noteID, read)));

  const items = titles.filter((title) => title !== null);

  if (items.length === 0) {
    return null;
  }

  const sentence =
    items.length === 1
      ? '1 note links to it, and stays:'
      : `${String(items.length)} notes link to it, and stay:`;

  return { lines: [{ sentence, items }] };
}

async function readTitle(noteID: string, read: ReadAct): Promise<string | null> {
  const found = await read('notebook.read', { noteID });

  if (found.kind !== 'found' || found.note.state === 'forgotten') {
    return null;
  }

  if (found.note.isPrivate) {
    return 'a private note';
  }

  return found.note.title === '' ? 'Untitled note' : found.note.title;
}
