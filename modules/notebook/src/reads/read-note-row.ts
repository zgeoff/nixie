import type { ReadTx } from '@heynixie/kernel';
import { readHeldItems } from '@heynixie/versions';
import type { HeldItem, HeldQuery } from '@heynixie/versions';
import { NOTEBOOK_NOTES } from '../notes/notebook-notes.ts';
import type { NoteRow, NotebookScope } from '../types.ts';

type Tx = ReadTx<NotebookScope>;

// A note by its ID, or null for one that nixie never had, that is forgotten or that is out of reach.
export async function readNoteRow(
  tx: Tx,
  noteID: string,
  asker: HeldQuery,
): Promise<NoteRow | null> {
  const row = await selectNoteRows(tx).where('items.item_id', '=', noteID).executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  const owners = await NOTEBOOK_NOTES.readOwners(tx, [noteID]);
  const held = await readHeldItems(tx.wired, owners, asker);

  const item = held.get(noteID);

  return item === undefined ? null : toNoteRow(row, item);
}

// Every note within reach that isn't forgotten, retired ones too, by its ID. With noteIDs, only those
// among them.
export async function readNoteRows(
  tx: Tx,
  asker: HeldQuery,
  noteIDs?: readonly string[],
): Promise<ReadonlyMap<string, NoteRow>> {
  const select = selectNoteRows(tx);

  const rows = await (
    noteIDs === undefined ? select : select.where('items.item_id', 'in', noteIDs)
  ).execute();

  const owners = await NOTEBOOK_NOTES.readOwners(tx, noteIDs);
  const held = await readHeldItems(tx.wired, owners, asker);

  return new Map(
    rows.flatMap((row) => {
      const item = held.get(row.item_id);

      return item === undefined ? [] : [[row.item_id, toNoteRow(row, item)]];
    }),
  );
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
      'notes.read_at_ms',
    ])
    .where('items.is_forgotten', '=', 0);
}

type JoinedRow = Awaited<ReturnType<ReturnType<typeof selectNoteRows>['execute']>>[number];

function toNoteRow(row: JoinedRow, item: HeldItem): NoteRow {
  return {
    agentID: item.agentID,
    isSystem: item.isSystem,
    isOwn: item.isOwn,
    noteID: row.item_id,
    shortID: row.short_id,
    version: row.version,
    firstVersion: row.first_version,
    isRetired: row.is_retired === 1,
    isPrivate: row.is_private === 1,
    editedAtMs: row.edited_at_ms,
    retireAtMs: row.retire_at_ms,
    readAtMs: row.read_at_ms,
  };
}
