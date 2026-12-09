import type { StepFailedError } from '@heynixie/tasks/runner';
import { buildLoopStepError } from './build-loop-step-error';
import type { LoopStep } from './types';

const refusedCause = 'The model API refused this input, so nixie will not send it again.';

// The step error of an input the model API refused as the caller's fault: final, and waiting for
// you. The payload's cause is the host's own text; the reason the API gave, which a guest wrote,
// goes in the error's message, which the step error keeps under the record's key.
export function buildRefusedError(loop: LoopStep, detail: string | undefined): StepFailedError {
  return buildLoopStepError(loop, 'invalid_request', {
    isWaitingForOwner: true,
    isFinal: true,
    causeText: refusedCause,
    ...(detail === undefined ? {} : { detail }),
  });
}
