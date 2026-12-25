import type { ReadTx } from '@heynixie/kernel';
import type { NoteContent, NoteRow, NotebookScope } from '../types.ts';
import { readNoteContent } from './read-note-contents.ts';
import { readNoteRow } from './read-note-row.ts';

export interface CurrentNote {
  readonly row: NoteRow;
  readonly content: NoteContent;
}

// A note at its current version, or null for one that nixie never had, that is forgotten or that can't
// be read.
export async function readNote(
  tx: ReadTx<NotebookScope>,
  noteID: string,
): Promise<CurrentNote | null> {
  const row = await readNoteRow(tx, noteID);

  if (row === null) {
    return null;
  }

  const content = await readNoteContent(tx, noteID);

  return content === null ? null : { row, content };
}
