import type { WriteTx } from '@heynixie/kernel';
import { THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import { readOwnThread } from '../thread/read-own-thread.ts';
import type { NewRun, ThreadsScope } from '../types.ts';
import { canUseOperation } from './can-use-operation.ts';
import { findMaxActionsIssue } from './find-max-actions-issue.ts';
import { pickAllowed } from './pick-allowed.ts';
import type { OperationsFor } from './pick-allowed.ts';

export interface Beginning {
  // The feature that asks, which begins runs only on the threads it opened.
  readonly feature: string;
  readonly threadID: string;
  readonly run: NewRun;
}

// Begins a run on an open thread. The run's operations stay inside the
// kind's column, less what the starter was not given.
export async function writeRunBegan(
  tx: WriteTx<ThreadsScope>,
  operationsFor: OperationsFor,
  beginning: Beginning,
): Promise<void> {
  const feature = beginning.feature;
  const threadID = beginning.threadID;
  const run = beginning.run;

  const thread = await readOwnThread(tx, feature, threadID);

  if (thread.state === 'ended') {
    throw new Error(`the thread ${threadID} has ended, so no run begins on it`);
  }

  if (thread.run_id !== null) {
    throw new Error(`the thread ${threadID} has a run; finish or stop it before the next`);
  }

  // Only the feature can stop its own subject, and a stop ends the run's work.
  if (!run.run.type.startsWith(`${feature}.`)) {
    throw new Error(`${feature} began a run of ${run.run.type}; a run is a subject of its own`);
  }

  // The run narrows operations and triggers alike, so this keeps them together.
  const most = pickAllowed(
    { ...thread, operations: null, only_uses: '[]' },
    operationsFor,
    () => false,
  );

  const wider = (run.operations ?? []).filter((name) => !most.operations.includes(name));

  if (wider.length > 0) {
    throw new Error(`the thread ${threadID} may not do ${wider.join(', ')}`);
  }

  const maxActions = run.maxActions ?? {};
  const isLimited = Object.keys(maxActions).length > 0;

  if (isLimited) {
    const installed = tx.wired.readInstalled().operations;

    const allowed = {
      operations: run.operations ?? most.operations,
      onlyUses: [...most.onlyUses, ...(run.onlyUses ?? [])],
    };

    const issue = findMaxActionsIssue(maxActions, (operation) =>
      installed.some((entry) => entry.operation === operation && canUseOperation(allowed, entry)),
    );

    if (issue !== null) {
      throw new Error(`the run on ${threadID} can't begin: ${issue}`);
    }
  }

  await tx.append({
    kind: THREAD_KINDS.runBegan,
    subject: { type: THREAD_SUBJECT_TYPE, id: threadID },
    clear: {
      run: { type: run.run.type, id: run.run.id },
      operations: run.operations === undefined ? null : [...run.operations],
      onlyUses: (run.onlyUses ?? []).map((limit) => ({ type: limit.type, in: [...limit.in] })),
      ...(isLimited ? { maxActions: { ...maxActions } } : {}),
    },
  });
}
