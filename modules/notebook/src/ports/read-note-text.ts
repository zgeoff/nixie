import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import { getNoteText } from '../notes/get-note-text.ts';
import { readNoteContent } from '../reads/read-note-contents.ts';
import { readNoteRow } from '../reads/read-note-row.ts';
import type { NoteText, NotebookScope } from '../types.ts';

// The whole current version of a note, for a run that takes a note as a file.
export async function readNoteText(
  tx: ReadTx<NotebookScope>,
  action: ActionOrigin,
  noteID: string,
): Promise<NoteText | 'not-allowed' | null> {
  const subject = { type: NOTE_SUBJECT_TYPE, id: noteID };

  if (!action.mayUse('notebook.read', [subject])) {
    return 'not-allowed';
  }

  const row = await readNoteRow(tx, noteID);

  if (row === null) {
    return null;
  }

  const content = await readNoteContent(tx, row.noteID);

  return content === null ? null : { text: getNoteText(content) };
}
