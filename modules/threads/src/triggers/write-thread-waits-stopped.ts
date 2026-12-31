import type { WriteTx } from '@heynixie/kernel';
import type { ThreadsScope } from '../types.ts';
import { readInboxWaits } from './read-inbox-waits.ts';
import type { StoppedTrigger, TriggerDeps } from './types.ts';
import { writeWaitStopped } from './write-wait-stopped.ts';

// Ends each wait that wakes a thread that ended for good, and returns those that the list showed.
// What a wait already delivered stays.
export async function writeThreadWaitsStopped(
  tx: WriteTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'getKnown'>,
  threadID: string,
): Promise<readonly StoppedTrigger[]> {
  const listed = await readInboxWaits(tx, threadID);

  const rows = await tx.db
    .selectFrom('threads_waits')
    .selectAll()
    .where('thread_id', '=', threadID)
    .orderBy('wait_id')
    .execute();

  for (const row of rows) {
    await writeWaitStopped(tx, deps, row);
  }

  return listed;
}
