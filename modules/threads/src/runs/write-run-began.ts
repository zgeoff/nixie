import type { WriteTx } from '@heynixie/kernel';
import { THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import type { NewRun, ThreadsScope } from '../types.ts';
import { readOwnThread } from './read-own-thread.ts';

export async function writeRunBegan(
  tx: WriteTx<ThreadsScope>,
  feature: string,
  threadID: string,
  run: NewRun,
): Promise<void> {
  const thread = await readOwnThread(tx, feature, threadID);

  if (thread.state === 'ended') {
    throw new Error(`the thread ${threadID} has ended, so no run begins on it`);
  }

  if (thread.run_id !== null) {
    throw new Error(`the thread ${threadID} has a run; finish it before the next`);
  }

  if (!run.run.type.startsWith(`${feature}.`)) {
    throw new Error(`${feature} began a run of ${run.run.type}; a run is a subject of its own`);
  }

  await tx.append({
    kind: THREAD_KINDS.runBegan,
    subject: { type: THREAD_SUBJECT_TYPE, id: threadID },
    clear: {
      run: { type: run.run.type, id: run.run.id },
      operations: run.operations === undefined ? null : [...run.operations],
    },
  });
}
