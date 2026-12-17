import type { ReadTx } from '@heynixie/kernel';
import { isNoteVisible } from '../decide/is-note-visible.ts';
import type { NoteRow, NotebookScope } from '../types.ts';
import { readNoteRow } from './read-note-row.ts';

// A note by its ID. A note the actor may not see reads as missing.
export async function readVisibleNote(
  tx: ReadTx<NotebookScope>,
  noteID: string,
  isAssistant: boolean,
): Promise<NoteRow | undefined> {
  const row = await readNoteRow(tx, noteID);

  return row !== undefined && isNoteVisible(isAssistant, row) ? row : undefined;
}
