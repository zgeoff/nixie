import type { OpenedKernel } from '../host/open-kernel.ts';
import { runLoopWork } from '../host/run-loop-work.ts';

// Makes the function that reports a round of a worker as a running loop does, on a host whose loops
// never started: one that failed for the reason, or one that succeeded for null.
export function makeReportRound(
  opened: OpenedKernel,
): (worker: string, failedFor: string | null) => Promise<void> {
  const failures = opened.context.failures;

  return async (worker, failedFor) => {
    await runLoopWork(
      {
        name: worker,
        work: () => (failedFor === null ? Promise.resolve() : Promise.reject(new Error(failedFor))),
      },
      {
        closing: new AbortController().signal,
        signal: new AbortController().signal,
        onFailure: failures.recordFailure,
        onSuccess: failures.clearWorker,
      },
      opened.context.clock.now(),
    );
  };
}
