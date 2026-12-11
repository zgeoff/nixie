import type { StepFailedError } from '@heynixie/tasks/runner';
import { buildLoopStepError } from './build-loop-step-error';
import { renderImageLimit } from './render-image-limit';
import type { LoopStep } from './types';

const refusedCause = 'The model API refused this input, so nixie will not send it again.';

// The step error of an input the model API refused as the caller's fault: final, and waiting for
// you. It names the refused request, and the reason the API gave stays in that request's end, under
// its key, because the reason can quote the input. `images` counts the images the request carried.
export function buildRefusedError(
  loop: LoopStep,
  request: number,
  images: number,
): StepFailedError {
  return buildLoopStepError(loop, 'invalid_request', {
    isWaitingForOwner: true,
    isFinal: true,
    causeText: images === 0 ? refusedCause : renderImagesCause(loop, images),
    detail: `the model API refused request ${request}`,
  });
}

function renderImagesCause(loop: LoopStep, images: number): string {
  const held = images === 1 ? '1 image' : `${String(images)} images`;

  return `${refusedCause} The input held ${held}, and this model's profile lets one request carry ${renderImageLimit(loop.loop.images)}. When the model takes fewer, lower the profile's images limit.`;
}
