import type { WriteTx } from '@heynixie/kernel';
import { THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import { readOwnThread } from '../thread/read-own-thread.ts';
import type { NewRun, ThreadsScope } from '../types.ts';

export interface Beginning {
  // The feature that asks, which begins runs only on the threads it opened.
  readonly feature: string;
  readonly threadID: string;
  readonly run: NewRun;
}

// Begins a run on an open thread. The run may do all the thread may.
export async function writeRunBegan(
  tx: WriteTx<ThreadsScope>,
  beginning: Beginning,
): Promise<void> {
  const feature = beginning.feature;
  const threadID = beginning.threadID;
  const run = beginning.run.run;

  const thread = await readOwnThread(tx, feature, threadID);

  if (thread.state === 'ended') {
    throw new Error(`the thread ${threadID} has ended, so no run begins on it`);
  }

  if (thread.run_id !== null) {
    throw new Error(`the thread ${threadID} has a run; finish or stop it before the next`);
  }

  // Only the feature can stop its own subject, and a stop ends the run's work.
  if (!run.type.startsWith(`${feature}.`)) {
    throw new Error(`${feature} began a run of ${run.type}; a run is a subject of its own`);
  }

  await tx.append({
    kind: THREAD_KINDS.runBegan,
    subject: { type: THREAD_SUBJECT_TYPE, id: threadID },
    clear: { run: { type: run.type, id: run.id }, operations: null, onlyUses: [] },
  });
}
