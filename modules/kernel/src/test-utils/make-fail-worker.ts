import type { OpenedKernel } from '../host/open-kernel.ts';
import { runLoopWork } from '../host/run-loop-work.ts';

// Makes the function that reports a round of a worker that failed for the reason, as a running loop
// does, on a host whose loops never started.
export function makeFailWorker(
  opened: OpenedKernel,
): (name: string, reason: string) => Promise<void> {
  const failures = opened.context.failures;

  return async (name, reason) => {
    await runLoopWork(
      { name, work: () => Promise.reject(new Error(reason)) },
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
