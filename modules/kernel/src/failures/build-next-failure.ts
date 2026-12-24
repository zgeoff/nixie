import type { FailingWorker } from '../types.ts';
import type { WorkFailure } from './types.ts';

// The failure with those before it in the same row: one more of them, since the first.
export function buildNextFailure(
  earlier: FailingWorker | undefined,
  failure: WorkFailure,
  nowMs: number,
): FailingWorker {
  return {
    worker: failure.worker,
    times: (earlier?.times ?? 0) + 1,
    sinceMs: earlier?.sinceMs ?? nowMs,
    reason: failure.reason,
    ...(failure.send === undefined ? {} : { send: failure.send }),
    ...(failure.notRetried === undefined ? {} : { notRetried: failure.notRetried }),
  };
}
