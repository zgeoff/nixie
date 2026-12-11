import type { StepFailedError } from '@heynixie/tasks/runner';
import { buildLoopStepError } from './build-loop-step-error';
import type { LoopStep } from './types';

const refusedCause = 'The model API refused this input, so nixie will not send it again.';

// The step error of an input the model API refused as the caller's fault: final, and waiting for
// you. It names the refused request, and the reason the API gave stays in that request's end, under
// its key, because the reason can quote the input.
export function buildRefusedError(loop: LoopStep, request: number): StepFailedError {
  return buildLoopStepError(loop, 'invalid_request', {
    isWaitingForOwner: true,
    isFinal: true,
    causeText: refusedCause,
    detail: `the model API refused request ${request}`,
  });
}
