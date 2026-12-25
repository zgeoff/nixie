import type { ReadTx } from '@heynixie/kernel';
import type { MemoryScope, StateChange } from '../../types.ts';

// Each time an item was retired, restored or ended by its end time, oldest first. An imported change
// has no row of memory's own, so it reads as its actor's.
export async function readStateChanges(
  tx: ReadTx<MemoryScope>,
  itemID: string,
): Promise<StateChange[]> {
  const rows = await tx.db
    .selectFrom('memory_item_changes')
    .leftJoin('memory_changes', 'memory_changes.change_id', 'memory_item_changes.change_id')
    .select([
      'memory_item_changes.kind',
      'memory_item_changes.version',
      'memory_item_changes.at_ms',
      'memory_item_changes.actor_id',
      'memory_changes.made_by',
    ])
    .where('memory_item_changes.item_id', '=', itemID)
    .where('memory_item_changes.kind', 'in', ['retire', 'restore'])
    .orderBy('memory_item_changes.seq')
    .execute();

  return rows.map((row) => ({
    kind: pickKind(row.kind === 'restore', row.made_by === 'end-time'),
    version: row.version,
    atMs: row.at_ms,
    actorID: row.actor_id,
  }));
}

function pickKind(isRestore: boolean, isByEndTime: boolean): StateChange['kind'] {
  if (isRestore) {
    return 'restored';
  }

  return isByEndTime ? 'lapsed' : 'retired';
}
