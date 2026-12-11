import type { StepFailedError } from '@heynixie/tasks/runner';
import { match } from 'ts-pattern';
import { ModelAPIError } from '../turn/model-api-error';
import { buildFailedTurnSpent } from './build-failed-turn-spent';
import { buildLoopStepError } from './build-loop-step-error';
import { buildRefusedError } from './build-refused-error';
import type { FailedFrame, LoopStep } from './types';

// The step error of a request the model API failed. A refused input is final and waits for you. An
// overflow reaches it only from a step whose compaction failed, and the next step compacts.
export function buildFailedRequestError(loop: LoopStep, frame: FailedFrame): StepFailedError {
  return match(frame.error)
    .with('invalid_request', () => buildRefusedError(loop, frame.detail))
    .with('auth', () => buildLoopStepError(loop, 'model_auth', { isWaitingForOwner: true }))
    .with('overflow', 'guest', 'aborted', (reason) =>
      buildLoopStepError(loop, reason, { isWaitingForOwner: false }),
    )
    .otherwise((kind) => {
      const providerName = loop.step.run.harness.providerName;

      return new ModelAPIError(kind, frame.detail, providerName, [buildFailedTurnSpent(loop)]);
    });
}
