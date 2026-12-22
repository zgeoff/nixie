import type { LoopRecord } from '../state/types.ts';
import type { ModelWait } from '../types.ts';
import type { Step } from './pick-step.ts';
import { sendUpdate } from './send-update.ts';
import type { KnownTurn, StepRun } from './types.ts';

export interface RetryFacts {
  readonly step: Step;
  readonly turn: readonly LoopRecord[];

  // What the step waits for before it can reach the model, or null.
  readonly waitsFor: ModelWait | null;
}

// Tells whoever follows the thread once when the turn begins to wait for its model, and once when
// the wait is over.
export function sendRetryUpdate(run: StepRun, known: KnownTurn, facts: RetryFacts): void {
  const about = { threadID: run.thread.threadID, turnID: known.turnID };
  const step = facts.step;
  const waitsFor = facts.waitsFor;

  if (waitsFor !== null) {
    if (known.waitsFor?.kind !== waitsFor.kind) {
      known.waitsFor = waitsFor;
      known.retryAtMs = null;

      sendUpdate(run.runtime, { kind: 'model-wait', ...about, waitsFor });
    }

    return;
  }

  if (step.kind !== 'wait') {
    if (known.retryAtMs !== null || known.waitsFor !== null) {
      known.retryAtMs = null;
      known.waitsFor = null;

      sendUpdate(run.runtime, { kind: 'retry-wait-ended', ...about });
    }

    return;
  }

  const failed = facts.turn.findLast((record) => record.kind === 'request-ended');

  if (
    known.retryAtMs === step.untilMs ||
    failed?.kind !== 'request-ended' ||
    failed.error === null
  ) {
    return;
  }

  known.retryAtMs = step.untilMs;
  known.waitsFor = null;

  sendUpdate(run.runtime, {
    kind: 'retry-wait',
    ...about,
    reason: failed.error,
    nextAtMs: step.untilMs,
  });
}
