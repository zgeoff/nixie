import type { LoopRecord } from '../state/types.ts';
import type { Step } from './pick-step.ts';
import { sendUpdate } from './send-update.ts';
import type { KnownTurn, StepRun } from './types.ts';

// Tells whoever follows the thread once when the turn begins to wait for its model, and once when
// the wait is over.
export function sendRetryUpdate(
  run: StepRun,
  known: KnownTurn,
  step: Step,
  turn: readonly LoopRecord[],
): void {
  const about = { threadID: run.thread.threadID, turnID: known.turnID };

  if (step.kind !== 'wait') {
    if (known.retryAtMs !== null) {
      known.retryAtMs = null;

      sendUpdate(run.runtime, { kind: 'retry-wait-ended', ...about });
    }

    return;
  }

  const failed = turn.findLast((record) => record.kind === 'request-ended');

  if (
    known.retryAtMs === step.untilMs ||
    failed?.kind !== 'request-ended' ||
    failed.error === null
  ) {
    return;
  }

  known.retryAtMs = step.untilMs;

  sendUpdate(run.runtime, {
    kind: 'retry-wait',
    ...about,
    reason: failed.error,
    nextAtMs: step.untilMs,
  });
}
