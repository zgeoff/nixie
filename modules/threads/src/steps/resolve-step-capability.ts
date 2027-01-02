import type { UntypedCapability, WriteTx } from '@heynixie/kernel';
import { pickAllowed } from '../runs/pick-allowed.ts';
import { collectThreadSubjects } from '../state/collect-thread-subjects.ts';
import type { ThreadRow } from '../state/read-thread-row.ts';
import { writeWorkerAssignment } from '../thread/write-worker-assignment.ts';
import type { ThreadsScope } from '../types.ts';
import type { StepDeps } from './run-step.ts';

type Resolution =
  | { readonly kind: 'ready'; readonly capability: UntypedCapability }
  | { readonly kind: 'held'; readonly reason: 'missing-identity' | 'inconsistent-binding' }
  | { readonly kind: 'stopped' };

export async function resolveStepCapability(
  deps: StepDeps,
  tx: WriteTx<ThreadsScope>,
  thread: ThreadRow,
): Promise<Resolution> {
  const cause = collectThreadSubjects(thread);

  const worker = await writeWorkerAssignment(tx, deps.worker, {
    id: thread.thread_id,
    assignment: thread.assignment,
    cause,
  });

  if (worker.kind !== 'active') {
    return worker;
  }

  const allowed = pickAllowed(thread, deps.operationsFor, deps.isTrigger);
  const bound = [...cause];

  for (const subject of [worker.subject, worker.membership]) {
    if (
      subject !== undefined &&
      !bound.some((existing) => existing.type === subject.type && existing.id === subject.id)
    ) {
      bound.unshift(subject);
    }
  }

  if (worker.grant !== undefined) {
    bound.push(worker.grant);
  }

  const run =
    thread.run_type === null || thread.run_id === null
      ? null
      : { type: thread.run_type, id: thread.run_id };

  const capability = deps.makeCapability(worker.actorID, allowed.operations, bound, {
    ...(worker.work === undefined ? {} : { work: worker.work }),
    ...(worker.operations === undefined ? {} : { onlyOperations: worker.operations }),
    onlyUses: [...allowed.onlyUses, ...(worker.onlyUses ?? [])],
    run,
  });

  return { kind: 'ready', capability };
}
