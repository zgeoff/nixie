import type { ReadTx } from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE } from '../constants.ts';
import { pickAllowed, pickColumnKind } from '../runs/pick-allowed.ts';
import type { OperationsFor } from '../runs/pick-allowed.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import { OPERATION_LIST } from '../state/thread-schemas.ts';
import type { NewWait, ThreadsScope } from '../types.ts';
import type { WaitGrant } from './pick-wait-triggers.ts';

// The grant a new wait keeps: the waiter's kind of thread, which is its feature's, the narrowing, and
// the last thread of the cause as it stands now, as a starter is kept.
export async function readNewGrant(
  tx: ReadTx<ThreadsScope>,
  operationsFor: OperationsFor,
  feature: string,
  wait: NewWait,
): Promise<WaitGrant> {
  const caller = wait.cause.findLast((subject) => subject.type === THREAD_SUBJECT_TYPE);
  const thread = caller === undefined ? null : await readThreadRow(tx, caller.id);

  if (caller !== undefined && thread === null) {
    throw new Error(`the cause names the thread ${caller.id}, which nixie does not know`);
  }

  const operations = wait.operations === undefined ? null : [...wait.operations];

  if (thread === null) {
    return { kind: feature, operations, ceiling: null };
  }

  const allowed = pickAllowed(thread, operationsFor, () => false);
  const column = pickColumnKind(thread);

  const withheld = [
    ...OPERATION_LIST.parse(JSON.parse(thread.withheld)),
    ...operationsFor(column).filter((name) => !allowed.operations.includes(name)),
  ];

  return {
    kind: feature,
    operations,
    ceiling: { kind: column, withheld: [...new Set(withheld)] },
  };
}
