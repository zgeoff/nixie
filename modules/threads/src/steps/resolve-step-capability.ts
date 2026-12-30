import type { UntypedCapability, WriteTx } from '@heynixie/kernel';
import { pickAllowed } from '../runs/pick-allowed.ts';
import { collectThreadSubjects } from '../state/collect-thread-subjects.ts';
import type { ThreadRow } from '../state/read-thread-row.ts';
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

  const worker = await deps.resolveWorker?.(tx.wired, thread.thread_id, cause);

  if (worker?.kind === 'held' || worker?.kind === 'stopped') {
    return worker;
  }

  const active = worker?.kind === 'active' ? worker : null;
  const allowed = pickAllowed(thread, deps.operationsFor, deps.isTrigger);
  const bound = [...cause];

  if (active !== null) {
    const binding =
      active.membership === undefined ? [active.subject] : [active.subject, active.membership];

    for (const subject of binding) {
      if (!bound.some((existing) => existing.type === subject.type && existing.id === subject.id)) {
        bound.unshift(subject);
      }
    }

    if (active.grant !== null) {
      bound.push(active.grant);
    }
  }

  const run =
    thread.run_type === null || thread.run_id === null
      ? null
      : { type: thread.run_type, id: thread.run_id };

  const capability = deps.makeCapability(
    active?.actorID ?? deps.actorID,
    allowed.operations,
    bound,
    {
      ...(active?.operations === undefined ? {} : { onlyOperations: active.operations }),
      onlyUses: [...allowed.onlyUses, ...(active?.onlyUses ?? [])],
      run,
    },
  );

  return { kind: 'ready', capability };
}
