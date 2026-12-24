import type { ReadTx } from '@heynixie/kernel';
import type { ThreadsScope } from '../types.ts';

// Whether the store was restored from a copy after this place in the log. It goes by the log's order,
// because the host that restored the copy may have a clock that runs behind.
export async function readIsRestoredSince(
  tx: ReadTx<ThreadsScope>,
  sinceSeq: number,
): Promise<boolean> {
  const row = await tx.db
    .selectFrom('threads_restored')
    .select('seq')
    .where('seq', '>', sinceSeq)
    .limit(1)
    .executeTakeFirst();

  return row !== undefined;
}
