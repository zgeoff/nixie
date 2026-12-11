import { buildInput } from '@heynixie/models';
import type { ModelInput } from '@heynixie/wire/loop';
import invariant from 'tiny-invariant';
import { buildLoopStepError } from './build-loop-step-error';
import { collectTranscript } from './collect-transcript';
import type { LoopStep } from './types';

// The input of the transcript the step sends. An images record that leaves an image out with no
// marker for it is a fault in the records, so the step sends nothing and waits for you.
export function buildTranscriptInput(loop: LoopStep): ModelInput {
  const built = buildInput(collectTranscript(loop.records));

  if (built.status === 'no_marker') {
    throw buildLoopStepError(loop, 'no_marker', {
      isWaitingForOwner: true,
      detail: `the images record holds no marker for image ${String(built.image)} of record ${String(built.record)}`,
    });
  }

  invariant(built.status === 'ready', `the loop step built no input: ${built.status}`);

  return built.input;
}
