import type { WriteTx } from '@heynixie/kernel';
import { THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import { collectLimitedRuns } from '../runs/collect-run-limits.ts';
import { parseFollowed, pickAllowed, pickColumnKind } from '../runs/pick-allowed.ts';
import type { OperationsFor } from '../runs/pick-allowed.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { ThreadRow } from '../state/read-thread-row.ts';
import { OPERATION_LIST } from '../state/thread-schemas.ts';
import type { Followed } from '../state/thread-schemas.ts';
import type { NewThread, ThreadsScope } from '../types.ts';

export interface Opening {
  // The feature that opens the thread, and so runs it.
  readonly feature: string;
  readonly thread: NewThread;

  // The thread has its starter's column in place of one of its own.
  readonly followsStarter: boolean;
}

// The feature that opens a thread runs it, and the thread's kind is that feature's name. It keeps
// what its starter may not do, as the starter stands now.
export async function writeThreadOpened(
  tx: WriteTx<ThreadsScope>,
  operationsFor: OperationsFor,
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

  // Operations and triggers share the column, so this keeps them together.
  const allowed = starter === null ? null : pickAllowed(starter, operationsFor, () => false);

  // The table may give this kind what the starter's kind never has, so what the starter's own
  // column holds and it was not given stays out of everything it starts.
  const withheld =
    starter === null || allowed === null
      ? []
      : [
          ...OPERATION_LIST.parse(JSON.parse(starter.withheld)),
          ...operationsFor(pickColumnKind(starter)).filter(
            (name) => !allowed.operations.includes(name),
          ),
        ];

  await tx.append({
    kind: THREAD_KINDS.opened,
    subject: { type: THREAD_SUBJECT_TYPE, id: thread.id },
    references: thread.cause.map((target) => ({ role: 'for', target })),
    clear: {
      feature,
      kind: feature,
      cause: thread.cause.map((subject) => ({ type: subject.type, id: subject.id })),
      startedBy: thread.startedBy ?? null,
      withheld: [...new Set(withheld)],
      inheritedUses: (allowed?.onlyUses ?? []).map((limit) => ({
        type: limit.type,
        in: [...limit.in],
      })),
      ...(opening.followsStarter && starter !== null ? { followed: buildFollowed(starter) } : {}),
    },
  });
}

// What the thread copies of its starter once, so a later narrowing of the starter's run doesn't reach
// it. A starter that follows another passes on that one's kind and limits beside its own.
function buildFollowed(starter: ThreadRow) {
  const followed = parseFollowed(starter);

  const own =
    starter.operations === null ? null : OPERATION_LIST.parse(JSON.parse(starter.operations));

  return {
    kind: pickColumnKind(starter),
    operations: pickNarrower(followed?.operations ?? null, own),
    limits: collectLimitedRuns(starter).map((limited) => ({
      run: { type: limited.run.type, id: limited.run.id },
      maxActions: { ...limited.maxActions },
    })),
  };
}

function pickNarrower(
  first: Followed['operations'],
  second: Followed['operations'],
): Followed['operations'] {
  if (first === null || second === null) {
    return first ?? second;
  }

  return first.filter((name) => second.includes(name));
}
