import type { ActionOrigin, WriteTx } from '@heynixie/kernel';
import type { ThreadsScope } from '../types.ts';
import { readAskerDraft } from './read-asker-draft.ts';
import { toSetWait } from './to-set-wait.ts';
import type { AskerWait, SetWaitForAsker, TriggerDeps } from './types.ts';
import { writeWaitSet } from './write-wait-set.ts';

export interface AskerRequest {
  // The feature that offers the trigger, which the service knows from the use.
  readonly feature: string;
  readonly action: Pick<ActionOrigin, 'cause' | 'onlyUses'> & { readonly actor?: { id: string } };
  readonly wait: AskerWait;
}

// Sets a wait for the thread that asked the feature to act.
export async function writeAskerWaitSet(
  tx: WriteTx<ThreadsScope>,
  deps: TriggerDeps,
  request: AskerRequest,
): Promise<SetWaitForAsker> {
  const draft = await readAskerDraft(tx, deps, request.feature, request);

  if (draft === null) {
    return { kind: 'no-asker' };
  }

  const set = await writeWaitSet(tx, deps, draft);

  return toSetWait(set);
}
