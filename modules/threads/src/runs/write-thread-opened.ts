import type { WriteTx } from '@heynixie/kernel';
import type { ThreadOwner } from '../attach-key.ts';
import { THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { NewThread, ThreadsScope } from '../types.ts';

export async function writeThreadOpened(
  tx: WriteTx<ThreadsScope>,
  owner: ThreadOwner,
  thread: NewThread,
): Promise<void> {
  const known = await readThreadRow(tx, thread.id);

  if (known !== null) {
    throw new Error(`the thread ${thread.id} is already open`);
  }

  await tx.append({
    kind: THREAD_KINDS.opened,
    subject: { type: THREAD_SUBJECT_TYPE, id: thread.id },
    references: thread.cause.map((target) => ({ role: 'for', target })),
    clear: {
      feature: owner.feature,
      kind: owner.kind,
      cause: thread.cause.map((subject) => ({ type: subject.type, id: subject.id })),
      startedBy: thread.startedBy ?? null,
    },
    payload: { name: thread.name },
  });
}
