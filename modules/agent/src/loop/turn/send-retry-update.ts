import type { ModelWait } from '../types.ts';
import type { Step } from './pick-step.ts';
import { sendModelWait } from './send-model-wait.ts';
import { sendUpdate } from './send-update.ts';
import { sendWaitEnded } from './send-wait-ended.ts';
import type { KnownTurn, StepRun } from './types.ts';

export interface RetryFacts {
  readonly step: Step;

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
    sendModelWait(run, waitsFor);

    return;
  }

  if (step.kind !== 'wait') {
    // Only a request that begins shows that the rules allow the place again.
    if (known.waitsFor?.kind !== 'place') {
      sendWaitEnded(run);
    }

    return;
  }

  if (known.retry?.nextAtMs === step.untilMs && known.retry.reason === step.reason) {
    return;
  }

  known.retry = { reason: step.reason, nextAtMs: step.untilMs };
  known.waitsFor = null;

  sendUpdate(run.runtime, {
    kind: 'retry-wait',
    ...about,
    reason: step.reason,
    nextAtMs: step.untilMs,
  });
}
