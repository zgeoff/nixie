import type { ReadTx } from '@heynixie/kernel';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import type { LinksTable, NoteRow, NotebookScope, Reader } from '../types.ts';
import { isNoteShown } from './is-note-shown.ts';
import { isTargetShown } from './is-target-shown.ts';
import { readLinksAt, readLinksFrom } from './read-links.ts';
import { readNoteRows } from './read-note-row.ts';

export interface ShownLinks {
  readonly rows: ReadonlyMap<string, NoteRow>;
  readonly outgoing: readonly LinksTable[];
  readonly incoming: readonly LinksTable[];
}

// The links from a note and to it, without those to or from a private note that the reader doesn't
// see.
export async function readShownLinks(
  tx: ReadTx<NotebookScope>,
  reader: Reader,
  noteID: string,
): Promise<ShownLinks> {
  const rows = await readNoteRows(tx);
  const from = await readLinksFrom(tx, noteID);
  const at = await readLinksAt(tx, { type: NOTE_SUBJECT_TYPE, id: noteID });

  return {
    rows,
    outgoing: from.filter((link) => isTargetShown(reader, rows, link)),
    incoming: at.filter((link) => {
      const source = rows.get(link.from_id);

      return source !== undefined && isNoteShown(reader, source);
    }),
  };
}
