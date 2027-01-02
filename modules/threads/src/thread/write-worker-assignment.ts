import type { SubjectRef, WriteTx } from '@heynixie/kernel';
import { THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import type { ThreadWorker, ThreadsOptions } from '../service/types.ts';
import { THREAD_SCHEMAS } from '../state/thread-schemas.ts';
import type { ThreadsScope } from '../types.ts';

interface Assignment {
  readonly id: string;
  readonly cause: readonly SubjectRef[];
  readonly assignment: string | null;
}

// Keep who was assigned, even before the first wake. Resolve the current grant at each step.
export async function writeWorkerAssignment(
  tx: WriteTx<ThreadsScope>,
  resolver: ThreadsOptions['worker'],
  thread: Assignment,
): Promise<ThreadWorker> {
  const worker =
    typeof resolver === 'string'
      ? { kind: 'active' as const, actorID: resolver }
      : await resolver(tx.wired, thread.id, thread.cause);

  if (worker.kind !== 'active') {
    return worker;
  }

  const assignment = THREAD_SCHEMAS.assigned.parse({
    actorID: worker.actorID,
    subject: worker.subject ?? null,
    membership: worker.membership ?? null,
    caller: worker.work?.caller ?? null,
    requesterID: worker.work?.requesterID ?? null,
    audience: worker.work === undefined ? null : [...new Set(worker.work.audience)].toSorted(),
  });

  if (thread.assignment === null) {
    await tx.append({
      kind: THREAD_KINDS.assigned,
      subject: { type: THREAD_SUBJECT_TYPE, id: thread.id },
      clear: assignment,
    });
  } else if (thread.assignment !== JSON.stringify(assignment)) {
    return { kind: 'held', reason: 'inconsistent-binding' };
  }

  return worker;
}
