import type { ReadTx } from '@heynixie/kernel';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { AllowedThread, ThreadsScope } from '../types.ts';
import { collectWithheld } from './collect-withheld.ts';
import { pickAllowed } from './pick-allowed.ts';
import type { IsTrigger, OperationsFor } from './pick-allowed.ts';

// What the thread may do now, with what nothing it starts may have either, or null for no thread.
export async function readAllowedThread(
  tx: ReadTx<ThreadsScope>,
  threadID: string,
  operationsFor: OperationsFor,
  isTrigger: IsTrigger,
): Promise<AllowedThread | null> {
  const thread = await readThreadRow(tx, threadID);

  return thread === null
    ? null
    : {
        ...pickAllowed(thread, operationsFor, isTrigger),
        withheld: collectWithheld(thread, operationsFor),
      };
}
