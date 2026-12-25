import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import { getNoteText } from '../notes/get-note-text.ts';
import { buildReader } from '../reads/build-reader.ts';
import { isNoteShown } from '../reads/is-note-shown.ts';
import { readNoteContent } from '../reads/read-note-contents.ts';
import { readNoteRow } from '../reads/read-note-row.ts';
import type { NoteText, NotebookOptions, NotebookScope } from '../types.ts';

// The whole current version of a note, for a run that takes a note as a file.
export async function readNoteText(
  tx: ReadTx<NotebookScope>,
  options: Pick<NotebookOptions, 'isOwner'>,
  action: ActionOrigin,
  noteID: string,
): Promise<NoteText | 'not-allowed' | null> {
  const subject = { type: NOTE_SUBJECT_TYPE, id: noteID };

  if (!action.mayUse('notebook.read', [subject])) {
    return 'not-allowed';
  }

  const row = await readNoteRow(tx, noteID);

  if (row === null || !isNoteShown(buildReader(options, action, false), row)) {
    return null;
  }

  const content = await readNoteContent(tx, row.noteID);

  return content === null
    ? null
    : { subject, text: getNoteText(content), isPrivate: row.isPrivate };
}
