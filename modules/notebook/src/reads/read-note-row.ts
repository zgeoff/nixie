import type { ReadTx } from '@heynixie/kernel';
import type { NoteRow, NotebookScope } from '../types.ts';

type Tx = ReadTx<NotebookScope>;

// A note by its ID, or null for one that nixie never had or that is forgotten.
export async function readNoteRow(tx: Tx, noteID: string): Promise<NoteRow | null> {
  const row = await selectNoteRows(tx).where('items.item_id', '=', noteID).executeTakeFirst();

  return row === undefined ? null : toNoteRow(row);
}

// Every note that isn't forgotten, retired ones too, by its ID.
export async function readNoteRows(tx: Tx): Promise<ReadonlyMap<string, NoteRow>> {
  const rows = await selectNoteRows(tx).execute();

  return new Map(rows.map((row) => [row.item_id, toNoteRow(row)]));
}

function selectNoteRows(tx: Tx) {
  return tx.db
    .selectFrom('notebook_note_items as items')
    .innerJoin('notebook_notes as notes', 'notes.note_id', 'items.item_id')
    .select([
      'items.item_id',
      'items.short_id',
      'items.version',
      'items.first_version',
      'items.is_retired',
      'notes.is_private',
      'notes.edited_at_ms',
      'notes.retire_at_ms',
      'notes.opened_at_ms',
      'notes.read_at_ms',
    ])
    .where('items.is_forgotten', '=', 0);
}

type JoinedRow = Awaited<ReturnType<ReturnType<typeof selectNoteRows>['execute']>>[number];

function toNoteRow(row: JoinedRow): NoteRow {
  return {
    noteID: row.item_id,
    shortID: row.short_id,
    version: row.version,
    firstVersion: row.first_version,
    isRetired: row.is_retired === 1,
    isPrivate: row.is_private === 1,
    editedAtMs: row.edited_at_ms,
    retireAtMs: row.retire_at_ms,
    openedAtMs: row.opened_at_ms,
    readAtMs: row.read_at_ms,
  };
}
