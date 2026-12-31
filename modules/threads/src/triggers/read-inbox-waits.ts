import type { ReadTx } from '@heynixie/kernel';
import type { ThreadsScope } from '../types.ts';
import { readWaitNote } from './read-wait-note.ts';
import { selectStandingWaits } from './select-standing-waits.ts';
import type { StoppedTrigger } from './types.ts';

// The triggers that wake this one thread, as the list shows them.
export async function readInboxWaits(
  tx: ReadTx<ThreadsScope>,
  threadID: string,
): Promise<readonly StoppedTrigger[]> {
  const rows = await selectStandingWaits(tx)
    .where('thread_id', '=', threadID)
    .where('owner', '!=', 'waiter')
    .execute();

  const listed: StoppedTrigger[] = [];

  for (const row of rows) {
    listed.push({ triggerID: row.wait_id, note: await readWaitNote(tx, row) });
  }

  return listed;
}
