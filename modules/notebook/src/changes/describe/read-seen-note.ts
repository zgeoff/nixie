import type { ReadTx } from '@heynixie/kernel';
import { isNoteVisible } from '../../decide/is-note-visible.ts';
import { readNoteRow } from '../../reads/read-note-row.ts';
import { readVersionContent } from '../../reads/read-version-content.ts';
import type { NoteRow, NotebookScope } from '../../types.ts';

export interface SeenNote {
  readonly row: NoteRow;
  readonly title: string;
  readonly basis: string;
}

export const UNSEEN_NOTE = "a note you can't read: it is private, or gone";

// The note as the owner sees it, or null for one the owner can't read. A card is drawn for the
// owner, so it never names a private note. Its basis changes whenever the note does, so an answer
// to a card drawn before the change is stale.
export async function readSeenNote(
  tx: ReadTx<NotebookScope>,
  noteID: string,
): Promise<SeenNote | null> {
  const row = await readNoteRow(tx, noteID);

  if (row === undefined || row.contentEventID === null) {
    return null;
  }

  // Opened even for a note the owner can't read, so a held call counts the note, and forgetting it
  // erases the call with the words it carries; the card still names nothing.
  const content = await readVersionContent(tx, row.contentEventID);

  if (!isNoteVisible(false, row)) {
    return null;
  }

  return { row, title: content.title, basis: `${row.state} at version ${row.version}` };
}
