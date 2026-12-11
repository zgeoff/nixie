import type { StepFailedError } from '@heynixie/tasks/runner';
import { match } from 'ts-pattern';
import { ModelAPIError } from '../turn/model-api-error';
import { buildFailedTurnSpent } from './build-failed-turn-spent';
import { buildLoopStepError } from './build-loop-step-error';
import { buildRefusedError } from './build-refused-error';
import type { FailedFrame, LoopStep } from './types';

// A refused input is final and waits for you, and an overflow here means the step's compaction
// failed. The API's detail can quote the input, so only the request's end keeps it, under its key,
// and the error, its log line and the step error carry the host's own text.
export function buildFailedRequestError(
  loop: LoopStep,
  frame: FailedFrame,
  images: number,
): StepFailedError {
  return match(frame.error)
    .with('invalid_request', () => buildRefusedError(loop, frame.request, images))
    .with('auth', () => buildLoopStepError(loop, 'model_auth', { isWaitingForOwner: true }))
    .with('overflow', 'guest', 'aborted', (reason) =>
      buildLoopStepError(loop, reason, { isWaitingForOwner: false }),
    )
    .otherwise((kind) => {
      const providerName = loop.step.run.harness.providerName;
      const detail = `the model API failed request ${frame.request} with ${kind}`;

      return new ModelAPIError(kind, detail, providerName, [buildFailedTurnSpent(loop)]);
    });
}
