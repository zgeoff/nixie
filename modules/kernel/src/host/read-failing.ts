import type { KernelContext } from '../kernel-parts.ts';
import type { FailingWorker } from '../types.ts';

// What keeps failing: each worker whose last round did, and each connected feature or operation that
// nixie can't use, which nobody would otherwise hear of.
export function readFailing(context: KernelContext): readonly FailingWorker[] {
  return [
    ...context.failing.values(),
    ...context.operations.listLeftOut().map((entry) => ({
      worker: entry.name,
      times: 1,
      sinceMs: context.clock.now(),
      reason: entry.reason,
    })),
  ];
}
