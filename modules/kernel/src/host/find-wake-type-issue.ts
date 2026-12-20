import type { AnyScope, Worker } from '../types.ts';

interface WorkerOwner {
  readonly name: string;
  readonly workers: readonly Worker<AnyScope>[];
}

// Why start refuses a worker that wakes on a subject type that no installed feature or service
// declares, or null, since a commit of that type never comes and the worker would wait in vain.
export function findWakeTypeIssue(
  owners: readonly WorkerOwner[],
  declared: ReadonlySet<string>,
): string | null {
  for (const owner of owners) {
    for (const worker of owner.workers) {
      const unknown = worker.wakesOn?.subjectTypes?.find((type) => !declared.has(type));

      if (unknown !== undefined) {
        return `the worker ${owner.name}/${worker.name} wakes on the subject type ${unknown}, which no installed feature or service declares`;
      }
    }
  }

  return null;
}
