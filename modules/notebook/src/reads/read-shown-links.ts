import type { ReadTx } from '@heynixie/kernel';
import type { HeldQuery } from '@heynixie/versions';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import type { LinksTable, NoteRow, NotebookScope } from '../types.ts';
import { readLinksAt, readLinksFrom } from './read-links.ts';
import { readNoteRows } from './read-note-row.ts';

export interface ShownLinks {
  readonly rows: ReadonlyMap<string, NoteRow>;
  readonly outgoing: readonly LinksTable[];
  readonly incoming: readonly LinksTable[];
}

// The links from a note and to it.
export async function readShownLinks(
  tx: ReadTx<NotebookScope>,
  noteID: string,
  asker: HeldQuery,
): Promise<ShownLinks> {
  const rows = await readNoteRows(tx, asker);
  const from = await readLinksFrom(tx, noteID);
  const at = await readLinksAt(tx, { type: NOTE_SUBJECT_TYPE, id: noteID });

  return {
    rows,
    outgoing: from,
    incoming: at.filter((link) => rows.has(link.from_id)),
  };
}
