import type { StepFailedError } from '@heynixie/tasks/runner';
import { match } from 'ts-pattern';
import { ModelAPIError } from '../turn/model-api-error';
import { buildFailedTurnSpent } from './build-failed-turn-spent';
import { buildLoopStepError } from './build-loop-step-error';
import type { FailedFrame, LoopStep } from './types';

// The step error of a request the model API failed. A refused input is final and waits for you.
// Until the loop step compacts, an overflow fails the step as any other failed request does.
export function buildFailedRequestError(loop: LoopStep, frame: FailedFrame): StepFailedError {
  return match(frame.error)
    .with('invalid_request', () =>
      buildLoopStepError(loop, 'invalid_request', {
        isWaitingForOwner: true,
        isFinal: true,
        causeText: frame.detail,
      }),
    )
    .with('auth', () => buildLoopStepError(loop, 'model_auth', { isWaitingForOwner: true }))
    .with('overflow', 'guest', 'aborted', (reason) =>
      buildLoopStepError(loop, reason, { isWaitingForOwner: false }),
    )
    .otherwise((kind) => {
      const providerName = loop.step.run.harness.providerName;

      return new ModelAPIError(kind, frame.detail, providerName, [buildFailedTurnSpent(loop)]);
    });
}
