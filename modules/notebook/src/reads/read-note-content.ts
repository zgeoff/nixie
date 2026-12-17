import type { ReadTx } from '@heynixie/kernel';
import type { NoteContent, NoteRow, NotebookScope } from '../types.ts';
import { readVersionContent } from './read-version-content.ts';

// The current content of a note, or null for a forgotten note, which has none.
export function readNoteContent(
  tx: ReadTx<NotebookScope>,
  row: NoteRow,
): Promise<NoteContent | null> {
  if (row.state === 'forgotten' || row.contentEventID === null) {
    return Promise.resolve(null);
  }

  return readVersionContent(tx, row.contentEventID);
}
