import type { ReadTx } from '@heynixie/kernel';
import { readNote } from '../reads/read-note.ts';
import type { CurrentNote } from '../reads/read-note.ts';
import type { NotebookScope } from '../types.ts';

export interface CardNote extends CurrentNote {
  readonly title: string;
}

// A note as a card names it, or null when it is gone.
export async function readCardNote(
  tx: ReadTx<NotebookScope>,
  noteID: string,
): Promise<CardNote | null> {
  const note = await readNote(tx, noteID);

  return note === null ? null : { ...note, title: note.content.title };
}
