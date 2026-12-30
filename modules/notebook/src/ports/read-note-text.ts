import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import { getNoteText } from '../notes/get-note-text.ts';
import { readAsker } from '../reads/read-asker.ts';
import { readNoteContent } from '../reads/read-note-contents.ts';
import { readNoteRow } from '../reads/read-note-row.ts';
import type { NoteText, NotebookOptions, NotebookScope } from '../types.ts';

// The whole current version of a note, for a run that takes a note as a file.
export async function readNoteText(
  tx: ReadTx<NotebookScope>,
  options: Pick<NotebookOptions, 'agents'>,
  action: ActionOrigin,
  noteID: string,
): Promise<NoteText | 'not-allowed' | null> {
  const subject = { type: NOTE_SUBJECT_TYPE, id: noteID };

  if (!action.mayUse('notebook.read', [subject])) {
    return 'not-allowed';
  }

  const asker = await readAsker(tx, options, action.actor);
  const row = await readNoteRow(tx, noteID, asker);

  if (row === null) {
    return null;
  }

  const content = await readNoteContent(tx, row.noteID);

  return content === null ? null : { text: getNoteText(content) };
}
