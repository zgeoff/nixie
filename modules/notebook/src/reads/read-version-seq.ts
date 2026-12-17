import type { ReadTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { NotebookScope } from '../types.ts';

// The log sequence of the event that made a note's version, from the notebook's versions changes.
export async function readVersionSeq(
  tx: ReadTx<NotebookScope>,
  noteID: string,
  version: number,
): Promise<number> {
  const row = await tx.db
    .selectFrom('notebook_note_changes')
    .select('seq')
    .where('item_id', '=', noteID)
    .where('version', '=', version)
    .where('kind', 'in', ['write', 'edit'])
    .executeTakeFirst();

  invariant(row !== undefined, `note ${noteID} has no change for version ${version}`);

  return row.seq;
}
