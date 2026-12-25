import type { ReadTx } from '@heynixie/kernel';
import type { MemoryScope } from '../../types.ts';

// Each version that one move wrote, with whether it is still its item's last change and whether it
// was undone.
export async function readMoveChanges(tx: ReadTx<MemoryScope>, moveID: string) {
  const rows = await tx.db
    .selectFrom('memory_changes as moved')
    .innerJoin('memory_item_changes as change', 'change.change_id', 'moved.change_id')
    .select((eb) => [
      'moved.item_id',
      'moved.change_id',
      'change.seq',
      'change.at_ms',
      'change.actor_id',
      eb
        .selectFrom('memory_item_changes as later')
        .select((later) => later.fn.max('later.seq').as('last_seq'))
        .whereRef('later.item_id', '=', 'moved.item_id')
        .as('last_seq'),
      eb
        .selectFrom('memory_item_changes as undoing')
        .select('undoing.change_id')
        .whereRef('undoing.undoes', '=', 'moved.change_id')
        .as('undone_by'),
    ])
    .where('moved.move_id', '=', moveID)
    .orderBy('change.seq')
    .execute();

  return rows.map((row) => ({
    itemID: row.item_id,
    changeID: row.change_id,
    seq: row.seq,
    atMs: row.at_ms,
    actorID: row.actor_id,
    isLatest: row.last_seq === row.seq,
    isUndone: row.undone_by !== null,
  }));
}
