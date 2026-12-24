import type { ReadTx } from '@heynixie/kernel';
import { readNoteContent } from '../reads/read-note-contents.ts';
import { readNoteRow } from '../reads/read-note-row.ts';
import type { NoteContent, NoteRow, NotebookScope } from '../types.ts';

export interface CardNote {
  readonly row: NoteRow;

  // null when the note can't be read
  readonly content: NoteContent | null;
  readonly title: string;
}

// A note as a card names it, or null when it is gone.
export async function readCardNote(
  tx: ReadTx<NotebookScope>,
  noteID: string,
): Promise<CardNote | null> {
  const row = await readNoteRow(tx, noteID);

  if (row === null) {
    return null;
  }

  const content = await readNoteContent(tx, noteID);

  return { row, content, title: content?.title ?? `${row.shortID}, which can't be read` };
}
