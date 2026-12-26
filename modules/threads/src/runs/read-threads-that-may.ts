import type { ReadTx } from '@heynixie/kernel';
import type { ThreadsScope } from '../types.ts';
import { canUseOperation } from './can-use-operation.ts';
import { pickAllowed } from './pick-allowed.ts';
import type { IsTrigger, OperationsFor } from './pick-allowed.ts';

// The open threads that may use at least one of the operations now, the oldest ID first.
export async function readThreadsThatMay(
  tx: ReadTx<ThreadsScope>,
  operationsFor: OperationsFor,
  isTrigger: IsTrigger,
  operations: readonly string[],
): Promise<readonly string[]> {
  const asked = tx.wired
    .readInstalled()
    .operations.filter((entry) => operations.includes(entry.operation));

  if (asked.length === 0) {
    return [];
  }

  const open = await tx.db
    .selectFrom('threads_threads')
    .selectAll()
    .where('state', '=', 'open')
    .orderBy('thread_id')
    .execute();

  return open
    .filter((thread) => {
      const allowed = pickAllowed(thread, operationsFor, isTrigger);

      return asked.some((entry) => canUseOperation(allowed, entry));
    })
    .map((thread) => thread.thread_id);
}
