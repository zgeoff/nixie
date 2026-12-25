import type { ReadTx } from '@heynixie/kernel';
import { PINNED_FLAG } from '../../constants.ts';
import type { MemoryScope } from '../../types.ts';

export interface OwnPinQuery {
  readonly threadID: string;
  readonly toldSeq: number;
}

// The pinned items that the thread itself changed since it was last told of the pins.
export async function readOwnPinIDs(
  tx: ReadTx<MemoryScope>,
  query: OwnPinQuery,
): Promise<readonly string[]> {
  const rows = await tx.db
    .selectFrom('memory_changes as made')
    .innerJoin('memory_item_flags as pin', (join) =>
      join.onRef('pin.item_id', '=', 'made.item_id').on('pin.flag', '=', PINNED_FLAG),
    )
    .select('made.item_id')
    .distinct()
    .where('made.thread_id', '=', query.threadID)
    .where('made.seq', '>', query.toldSeq)
    .execute();

  return rows.map((row) => row.item_id);
}
