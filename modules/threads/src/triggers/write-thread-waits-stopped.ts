import type { WriteTx } from '@heynixie/kernel';
import type { ThreadsScope } from '../types.ts';
import type { TriggerDeps } from './types.ts';
import { writeWaitStopped } from './write-wait-stopped.ts';

// Ends each wait that wakes a thread that ended for good. What a wait already delivered stays.
export async function writeThreadWaitsStopped(
  tx: WriteTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'getKnown'>,
  threadID: string,
): Promise<void> {
  const rows = await tx.db
    .selectFrom('threads_waits')
    .selectAll()
    .where('thread_id', '=', threadID)
    .orderBy('wait_id')
    .execute();

  for (const row of rows) {
    await writeWaitStopped(tx, deps, row);
  }
}
