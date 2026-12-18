import type { WriteTx } from '@heynixie/kernel';
import { THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import type { NewRun, ThreadsScope } from '../types.ts';
import { pickReach } from './pick-reach.ts';
import type { OperationsFor } from './pick-reach.ts';
import { readOwnThread } from './read-own-thread.ts';

export interface RunRequest {
  readonly feature: string;
  readonly threadID: string;
  readonly run: NewRun;
}

export async function writeRunBegan(
  tx: WriteTx<ThreadsScope>,
  request: RunRequest,
  operationsFor: OperationsFor,
): Promise<void> {
  const feature = request.feature;
  const threadID = request.threadID;
  const run = request.run;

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

  const most = pickReach(
    { ...thread, operations: null, only_uses: '[]' },
    operationsFor,
  ).operations;

  const wider = (run.operations ?? []).filter((name) => !most.includes(name));

  if (wider.length > 0) {
    throw new Error(`the thread ${threadID} was never given ${wider.join(', ')}`);
  }

  await tx.append({
    kind: THREAD_KINDS.runBegan,
    subject: { type: THREAD_SUBJECT_TYPE, id: threadID },
    clear: {
      run: { type: run.run.type, id: run.run.id },
      operations: run.operations === undefined ? null : [...run.operations],
      onlyUses: (run.onlyUses ?? []).map((limit) => ({ type: limit.type, in: [...limit.in] })),
    },
  });
}
