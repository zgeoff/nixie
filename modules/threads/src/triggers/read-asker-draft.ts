import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { pickColumnKind } from '../runs/pick-allowed.ts';
import type { AskerWait, ThreadsScope } from '../types.ts';
import { readCallingThread } from './read-calling-thread.ts';
import { toLastingCause } from './to-lasting-cause.ts';
import type { WaitDraft } from './types.ts';

// A wait that the feature offering the trigger sets for the thread that asked it to act, or null when
// no thread did, or the one that did has ended. It hears by the thread's column and the action's
// limits alone, so a run that may only send mail still hears the reply.
export async function readAskerDraft(
  tx: ReadTx<ThreadsScope>,
  feature: string,
  action: Pick<ActionOrigin, 'cause' | 'onlyUses'>,
  wait: AskerWait,
): Promise<WaitDraft | null> {
  const asker = await readCallingThread(tx, action.cause);

  if (asker?.state !== 'open') {
    return null;
  }

  return {
    owner: 'asker',
    feature,
    key: wait.key,
    threadID: asker.thread_id,
    when: { on: `${feature}.${wait.name}`, match: wait.match },
    grant: {
      kind: pickColumnKind(asker),
      operations: null,
      ceiling: null,
      onlyUses: action.onlyUses,
    },
    cause: toLastingCause(action.cause, asker),
    copies: wait.copies ?? [],
    windowMs: wait.windowMs,
    untilMs: undefined,
  };
}
