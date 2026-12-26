import type { ReadTx } from '@heynixie/kernel';
import type { MemoryScope, StateChange } from '../../types.ts';

// Each time an item was retired, restored or ended by its end time, oldest first. An imported change
// has no row of memory's own. The importer gives a lapse to the system actor.
export async function readStateChanges(
  tx: ReadTx<MemoryScope>,
  itemID: string,
): Promise<StateChange[]> {
  const rows = await tx.db
    .selectFrom('memory_item_changes')
    .leftJoin('memory_changes', 'memory_changes.change_id', 'memory_item_changes.change_id')
    .leftJoin('memory_facts', (join) =>
      join
        .onRef('memory_facts.item_id', '=', 'memory_item_changes.item_id')
        .onRef('memory_facts.version', '=', 'memory_item_changes.version'),
    )
    .select([
      'memory_facts.until_ms',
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

  return rows.map((row) => {
    const isByEndTime =
      row.made_by === 'end-time' || (row.made_by === null && row.actor_id.startsWith('system/'));

    const kind = pickKind(row.kind === 'restore', isByEndTime);

    return {
      kind,
      version: row.version,
      atMs: kind === 'lapsed' ? (row.until_ms ?? row.at_ms) : row.at_ms,
      actorID: row.actor_id,
    };
  });
}

function pickKind(isRestore: boolean, isByEndTime: boolean): StateChange['kind'] {
  if (isRestore) {
    return 'restored';
  }

  return isByEndTime ? 'lapsed' : 'retired';
}
