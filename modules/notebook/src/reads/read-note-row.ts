import type { ReadTx } from '@heynixie/kernel';
import type { NoteRow, NotebookScope } from '../types.ts';
import { pickVersionKind } from './pick-version-kind.ts';

// A note by its ID, from the notebook's table and its versions item; undefined for no such note.
export async function readNoteRow(
  tx: ReadTx<NotebookScope>,
  noteID: string,
): Promise<NoteRow | undefined> {
  const rows = await selectNoteRows(tx).where('notes.note_id', '=', noteID).execute();

  const [row] = rows;

  return row === undefined ? undefined : toNoteRow(row);
}

export function selectNoteRows(tx: ReadTx<NotebookScope>) {
  return tx.db
    .selectFrom('notebook_notes as notes')
    .innerJoin('notebook_note_items as items', 'items.item_id', 'notes.note_id')
    .select([
      'notes.note_id',
      'notes.state',
      'notes.is_private',
      'notes.created_at_ms',
      'notes.edited_at_ms',
      'notes.retired_at_ms',
      'notes.forgotten_at_ms',
      'items.short_id',
      'items.version',
      'items.first_version',
      'items.event_id',
    ]);
}

export interface JoinedNoteRow {
  readonly note_id: string;
  readonly state: NoteRow['state'];
  readonly is_private: number;
  readonly created_at_ms: number;
  readonly edited_at_ms: number;
  readonly retired_at_ms: number | null;
  readonly forgotten_at_ms: number | null;
  readonly short_id: string;
  readonly version: number;
  readonly first_version: number;
  readonly event_id: string;
}

export function toNoteRow(row: JoinedNoteRow): NoteRow {
  return {
    noteID: row.note_id,
    shortID: row.short_id,
    state: row.state,
    version: row.version,
    contentEvent:
      row.state === 'forgotten'
        ? null
        : { eventID: row.event_id, kind: pickVersionKind(row.version, row.first_version) },
    isPrivate: row.is_private === 1,
    createdAtMs: row.created_at_ms,
    editedAtMs: row.edited_at_ms,
    retiredAtMs: row.retired_at_ms,
    forgottenAtMs: row.forgotten_at_ms,
  };
}
