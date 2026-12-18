import type { WriteTx } from '@heynixie/kernel';
import type { ThreadOwner } from '../attach-key.ts';
import { THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import { OPERATION_LIST } from '../state/thread-schemas.ts';
import type { NewThread, ThreadsScope } from '../types.ts';
import { pickReach } from './pick-reach.ts';
import type { OperationsFor } from './pick-reach.ts';

export async function writeThreadOpened(
  tx: WriteTx<ThreadsScope>,
  owner: ThreadOwner,
  thread: NewThread,
  operationsFor: OperationsFor,
): Promise<void> {
  const known = await readThreadRow(tx, thread.id);

  if (known !== null) {
    throw new Error(`the thread ${thread.id} is already open`);
  }

  const starter = thread.startedBy === undefined ? null : await readThreadRow(tx, thread.startedBy);
  const held = starter === null ? null : pickReach(starter, operationsFor);

  // The table may give this kind what the starter's kind never has. What a run was narrowed out of
  // stays out of everything it starts.
  const withheld =
    starter === null || held === null
      ? []
      : [
          ...OPERATION_LIST.parse(JSON.parse(starter.withheld)),
          ...operationsFor(starter.kind).filter((name) => !held.operations.includes(name)),
        ];

  await tx.append({
    kind: THREAD_KINDS.opened,
    subject: { type: THREAD_SUBJECT_TYPE, id: thread.id },
    references: thread.cause.map((target) => ({ role: 'for', target })),
    clear: {
      feature: owner.feature,
      kind: owner.kind,
      cause: thread.cause.map((subject) => ({ type: subject.type, id: subject.id })),
      startedBy: thread.startedBy ?? null,
      withheld: [...new Set(withheld)],
      inheritedUses: (held?.onlyUses ?? []).map((limit) => ({
        type: limit.type,
        in: [...limit.in],
      })),
    },
    payload: { name: thread.name },
  });
}
