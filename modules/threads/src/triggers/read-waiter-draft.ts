import type { ReadTx } from '@heynixie/kernel';
import { collectWithheld } from '../runs/collect-withheld.ts';
import { pickColumnKind } from '../runs/pick-allowed.ts';
import type { OperationsFor } from '../runs/pick-allowed.ts';
import type { NewWait, ThreadsScope } from '../types.ts';
import { readCallingThread } from './read-calling-thread.ts';
import type { WaitDraft } from './types.ts';

// A feature's own wait. It hears by the feature's kind of thread, inside the narrowing, and the last
// thread of the cause as it stands now is a ceiling on it, as a starter is.
export async function readWaiterDraft(
  tx: ReadTx<ThreadsScope>,
  operationsFor: OperationsFor,
  feature: string,
  wait: NewWait,
): Promise<WaitDraft> {
  const caller = await readCallingThread(tx, wait.cause);

  return {
    owner: 'waiter',
    feature,
    key: wait.key,
    threadID: null,
    when: wait.when,
    grant: {
      kind: feature,
      operations: wait.operations ?? null,
      ceiling:
        caller === null
          ? null
          : { kind: pickColumnKind(caller), withheld: collectWithheld(caller, operationsFor) },
      onlyUses: wait.onlyUses ?? [],
    },
    cause: wait.cause,
    subjects: wait.subjects ?? [],
    windowMs: wait.windowMs,
    untilMs: wait.untilMs,
  };
}
