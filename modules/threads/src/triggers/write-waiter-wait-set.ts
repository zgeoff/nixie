import type { WriteTx } from '@heynixie/kernel';
import type { ThreadsScope } from '../types.ts';
import { readWaiterDraft } from './read-waiter-draft.ts';
import { toSetWait } from './to-set-wait.ts';
import type { NewWait, SetWait, TriggerDeps } from './types.ts';
import { writeWaitSet } from './write-wait-set.ts';

// Sets a feature's own wait.
export async function writeWaiterWaitSet(
  tx: WriteTx<ThreadsScope>,
  deps: TriggerDeps,
  feature: string,
  wait: NewWait,
): Promise<SetWait> {
  const draft = await readWaiterDraft(tx, deps.operationsFor, feature, wait);
  const set = await writeWaitSet(tx, deps, draft);

  return toSetWait(set);
}
