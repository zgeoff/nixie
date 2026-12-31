import type { ReadTx } from '@heynixie/kernel';
import type { ThreadsScope } from '../types.ts';
import type { TriggerDeps, WaitRow } from './types.ts';

// The thread a trigger belongs to and the one agent it wakes there, or null for every agent. A
// trigger set before triggers belonged to a shared thread wakes the one agent of its inbox.
export async function readListedPlace(
  tx: Pick<ReadTx<ThreadsScope>, 'wired'>,
  deps: Pick<TriggerDeps, 'targets'>,
  row: Pick<WaitRow, 'thread_id' | 'target_id' | 'agent_id'>,
): Promise<{ readonly threadID: string; readonly agentID: string | null } | null> {
  if (row.target_id !== null) {
    return { threadID: row.target_id, agentID: row.agent_id };
  }

  if (row.thread_id === null) {
    return null;
  }

  const place = await deps.targets?.readInboxPlace(tx.wired, row.thread_id);

  return place ?? { threadID: row.thread_id, agentID: null };
}
