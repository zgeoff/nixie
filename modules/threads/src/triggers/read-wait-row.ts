import type { ReadTx } from '@heynixie/kernel';
import type { ThreadsScope } from '../types.ts';
import type { WaitRow } from './types.ts';

// The waiter's wait under its own key, or null.
export async function readWaitRow(
  tx: ReadTx<ThreadsScope>,
  feature: string,
  key: string,
): Promise<WaitRow | null> {
  const row = await tx.db
    .selectFrom('threads_waits')
    .selectAll()
    .where('feature', '=', feature)
    .where('key', '=', key)
    .executeTakeFirst();

  return row ?? null;
}
