import type { ReadTx } from '@heynixie/kernel';
import type { MemoryScope } from '../../types.ts';

export interface HeldQuery {
  readonly threadID: string;

  // where the thread's transcript opened
  readonly afterSeq: number;
}

// The version whose words the thread's own tools last showed it, by item, since its transcript opened.
export async function readHeld(
  tx: ReadTx<MemoryScope>,
  query: HeldQuery,
): Promise<ReadonlyMap<string, number>> {
  const rows = await tx.db
    .selectFrom('memory_held')
    .select(['item_id', 'words_version'])
    .where('thread_id', '=', query.threadID)
    .where('seq', '>', query.afterSeq)
    .execute();

  return new Map(rows.map((row) => [row.item_id, row.words_version]));
}
