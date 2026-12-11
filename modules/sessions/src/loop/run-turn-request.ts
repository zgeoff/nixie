import { serializeInput } from '@heynixie/models';
import type { ModelInput } from '@heynixie/wire/loop';
import { buildFailedRequestError } from './build-failed-request-error';
import { buildLoopStepError } from './build-loop-step-error';
import { buildRefusedError } from './build-refused-error';
import { buildTranscriptInput } from './build-transcript-input';
import { collectImageBytes } from './collect-image-bytes';
import { collectTranscript } from './collect-transcript';
import { hashText } from './hash-text';
import { pickRefusedRequest } from './pick-refused-request';
import { pickRequestEstimate } from './pick-request-estimate';
import { readTranscriptImages } from './read-transcript-images';
import { runLoopAnswer } from './run-loop-answer';
import { runModelRequest } from './run-model-request';
import type { LoopStep } from './types';
import { waitAtLoopPoint } from './wait-at-loop-point';
import { writeImageCut } from './write-image-cut';
import { writeUnansweredEnd } from './write-unanswered-end';

// how a turn's request ended, when its end throws no step error
export type TurnRequestEnd = 'ended' | 'overflowed';

// Leaves the oldest images out when the input's images pass the limit, builds the input from the
// transcript, stores the request's start, and sends it to a new guest. An input the model API
// refused is never sent again. An overflow is stored and left to the caller, which compacts.
export async function runTurnRequest(loop: LoopStep): Promise<TurnRequestEnd> {
  await writeImageCut(loop);

  const images = await readTranscriptImages(loop);

  const input = buildTranscriptInput(loop);
  const serialized = serializeInput(input);
  const inputHash = hashText(serialized);
  const refused = pickRefusedRequest(loop.records, inputHash);
  const carried = countInputImages(input);

  if (refused !== null) {
    throw buildRefusedError(loop, refused, carried);
  }

  if (NIXIE_TEST_BUILD) {
    await waitAtLoopPoint(loop, 'loop.request.before');
  }

  const sent = await runModelRequest(loop, {
    purpose: 'turn',
    input,
    serialized,
    inputHash,
    images: collectImageBytes(images),
  });

  const end = sent.end;

  if (end.kind === 'answer') {
    const estimate = pickRequestEstimate(collectTranscript(loop.records), sent.inputBytes);

    await runLoopAnswer(loop, sent.request, end.frame, estimate);

    return 'ended';
  }

  await writeUnansweredEnd(loop, sent, end);

  if (end.kind === 'aborted') {
    return 'ended';
  }

  if (end.kind === 'guest_failed') {
    throw buildLoopStepError(loop, 'guest', { isWaitingForOwner: false });
  }

  if (NIXIE_TEST_BUILD) {
    await waitAtLoopPoint(loop, 'loop.request.failed');
  }

  if (end.frame.error === 'overflow') {
    return 'overflowed';
  }

  throw buildFailedRequestError(loop, end.frame, carried);
}

// the image blocks the input sends, after an images record put a marker in place of each it left out
function countInputImages(input: ModelInput): number {
  return input.messages
    .flatMap((message) => (message.role === 'assistant' ? [] : message.content))
    .filter((block) => block.type === 'image').length;
}
