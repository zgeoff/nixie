import type { WriteTx } from '@heynixie/kernel';
import { THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import { pickColumnKind } from '../runs/pick-allowed.ts';
import type { ThreadsOptions } from '../service/types.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { NewThread, ThreadsScope } from '../types.ts';
import { writeWorkerAssignment } from './write-worker-assignment.ts';

export interface Opening {
  // The feature that opens the thread, and so runs it.
  readonly feature: string;
  readonly thread: NewThread;

  // The thread has its starter's column in place of one of its own.
  readonly followsStarter: boolean;
}

// The feature that opens a thread runs it, and the thread's kind is that feature's name.
export async function writeThreadOpened(
  tx: WriteTx<ThreadsScope>,
  options: Pick<ThreadsOptions, 'worker'>,
  opening: Opening,
): Promise<void> {
  const feature = opening.feature;
  const thread = opening.thread;

  const known = await readThreadRow(tx, thread.id);

  if (known !== null) {
    throw new Error(`the thread ${thread.id} is already open`);
  }

  // A late result climbs the starters of ended threads, so each must lead back to an older thread.
  const starter = thread.startedBy === undefined ? null : await readThreadRow(tx, thread.startedBy);

  if (thread.startedBy !== undefined && starter === null) {
    throw new Error(
      `the thread ${thread.id} names ${thread.startedBy} as its starter, which is no thread opened before it`,
    );
  }

  if (opening.followsStarter && starter === null) {
    throw new Error(
      `the thread ${thread.id} follows its starter, so open it with the thread that starts it`,
    );
  }

  await tx.append({
    kind: THREAD_KINDS.opened,
    subject: { type: THREAD_SUBJECT_TYPE, id: thread.id },
    references: thread.cause.map((target) => ({ role: 'for', target })),
    clear: {
      feature,
      kind: feature,
      cause: thread.cause.map((subject) => ({ type: subject.type, id: subject.id })),
      startedBy: thread.startedBy ?? null,
      ...(opening.followsStarter && starter !== null
        ? { followed: { kind: pickColumnKind(starter) } }
        : {}),
    },
  });

  await writeWorkerAssignment(tx, options.worker, {
    id: thread.id,
    cause: [{ type: THREAD_SUBJECT_TYPE, id: thread.id }, ...thread.cause],
    assignment: null,
  });
}
