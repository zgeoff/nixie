import type { StepFailedError } from '@heynixie/tasks/runner';
import { buildLoopStepError } from './build-loop-step-error';
import { collectImageBlocks } from './collect-image-blocks';
import { collectTranscript } from './collect-transcript';
import { renderImageLimit } from './render-image-limit';
import type { LoopStep } from './types';

const refusedCause = 'The model API refused this input, so nixie will not send it again.';

// The step error of an input the model API refused as the caller's fault: final, and waiting for
// you. It names the refused request, and the reason the API gave stays in that request's end, under
// its key, because the reason can quote the input. An input with images names the profile's limit.
export function buildRefusedError(loop: LoopStep, request: number): StepFailedError {
  return buildLoopStepError(loop, 'invalid_request', {
    isWaitingForOwner: true,
    isFinal: true,
    causeText: isHoldingImages(loop) ? renderImagesCause(loop) : refusedCause,
    detail: `the model API refused request ${request}`,
  });
}

function isHoldingImages(loop: LoopStep): boolean {
  return collectTranscript(loop.records).some((record) => collectImageBlocks(record).length > 0);
}

function renderImagesCause(loop: LoopStep): string {
  return `${refusedCause} The input held images, and this model's profile lets one request carry ${renderImageLimit(loop.loop.images)}. When the model takes fewer, lower the profile's images limit.`;
}
