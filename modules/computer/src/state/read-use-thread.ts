import type { ActionID, ReadTx, WiredRead } from '@heynixie/kernel';
import type { ReadActionThread } from '@heynixie/threads';
import { toTagged } from '@zgeoff/std';
import type { ComputerScope } from '../types.ts';

// The newest views and openings that are read for a thread. One act of the assistant writes one of
// each, and the rest of the desktop's uses name no thread.
const USES_READ = 100;

// The thread of the newest use of the desktop that names one, or null when none of the newest does.
export async function readUseThread(
  tx: Pick<ReadTx<ComputerScope>, 'db'> & { readonly wired: WiredRead },
  readActionThread: ReadActionThread,
): Promise<string | null> {
  const views = await tx.db
    .selectFrom('computer_views')
    .select(['seq', 'action_id'])
    .where('action_id', 'is not', null)
    .orderBy('seq', 'desc')
    .limit(USES_READ)
    .execute();

  const openings = await tx.db
    .selectFrom('computer_openings')
    .select(['seq', 'action_id'])
    .orderBy('seq', 'desc')
    .limit(USES_READ)
    .execute();

  const newest = [...views, ...openings].toSorted((one, other) => other.seq - one.seq);

  const actionIDs = new Set(newest.flatMap((use) => use.action_id ?? []));

  for (const actionID of actionIDs) {
    const threadID = await readActionThread(tx.wired, toTagged<ActionID>(actionID));

    if (threadID !== null) {
      return threadID;
    }
  }

  return null;
}
