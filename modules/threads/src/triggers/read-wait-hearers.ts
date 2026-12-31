import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import type { ThreadsScope } from '../types.ts';
import { isThreadWait } from './can-wait-listen.ts';
import type { TriggerDeps, WaitRow } from './types.ts';

type HeardWait = Pick<WaitRow, 'trigger_name' | 'thread_id' | 'target_id' | 'agent_id'>;

// The threads that a firing of the wait wakes now: its own, or for the trigger of a whole thread,
// each agent there that could hear it.
export async function readWaitHearers(
  tx: Pick<ReadTx<ThreadsScope>, 'wired'>,
  deps: Pick<TriggerDeps, 'getKnown' | 'targets'>,
  row: HeardWait,
  uses: readonly SubjectRef[],
): Promise<readonly string[]> {
  if (!isThreadWait(row) || row.target_id === null) {
    return row.thread_id === null ? [] : [row.thread_id];
  }

  const hearers = await deps.targets?.readHearers(tx.wired, {
    threadID: row.target_id,
    needs: deps.getKnown().offers.get(row.trigger_name)?.trigger.needs,
    uses,
  });

  return hearers ?? [];
}
