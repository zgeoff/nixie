import type { ReadTx } from '@heynixie/kernel';
import type { ThreadsScope } from '../types.ts';

export async function readWorkingThreadIDs(tx: ReadTx<ThreadsScope>): Promise<readonly string[]> {
  const rows = await tx.db
    .selectFrom('threads_threads')
    .select('thread_id')
    .where('state', '=', 'open')
    .where((eb) => eb.or([eb('is_stepping', '=', 1), eb('is_turn_open', '=', 1)]))
    .orderBy('thread_id')
    .execute();

  return rows.map((row) => row.thread_id);
}
