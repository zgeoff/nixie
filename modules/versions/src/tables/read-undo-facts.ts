import type { ChangeRow, TableNames } from '../types.ts';
import { toTableReader } from './to-table-reader.ts';

export interface UndoFacts {
  readonly change: ChangeRow;
  readonly isUndone: boolean;
  readonly isLatest: boolean;
}

// What an undo of one change needs to know: the change, whether a later change already undid it,
// and whether any change to its item came after it.
export async function readUndoFacts(
  db: object,
  names: TableNames,
  changeID: string,
): Promise<UndoFacts | null> {
  const reader = toTableReader<ChangeRow>(db);

  const change = await reader
    .selectFrom(names.changes)
    .selectAll()
    .where('change_id', '=', changeID)
    .executeTakeFirst();

  if (change === undefined) {
    return null;
  }

  const undoing = await reader
    .selectFrom(names.changes)
    .select('change_id')
    .where('undoes', '=', changeID)
    .executeTakeFirst();

  const later = await reader
    .selectFrom(names.changes)
    .select('change_id')
    .where('item_id', '=', change.item_id)
    .where('seq', '>', change.seq)
    .executeTakeFirst();

  return { change, isUndone: undoing !== undefined, isLatest: later === undefined };
}
