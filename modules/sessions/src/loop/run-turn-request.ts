import { buildInput, serializeInput } from '@heynixie/models';
import invariant from 'tiny-invariant';
import { buildFailedRequestError } from './build-failed-request-error';
import { buildLoopStepError } from './build-loop-step-error';
import { buildRefusedError } from './build-refused-error';
import { collectTranscript } from './collect-transcript';
import { hashText } from './hash-text';
import { pickRefusedDetail } from './pick-refused-detail';
import { pickRequestEstimate } from './pick-request-estimate';
import { runLoopAnswer } from './run-loop-answer';
import { runModelRequest } from './run-model-request';
import type { LoopStep } from './types';
import { waitAtLoopPoint } from './wait-at-loop-point';
import { writeUnansweredEnd } from './write-unanswered-end';

// how a turn's request ended, when its end throws no step error
export type TurnRequestEnd = 'ended' | 'overflowed';

// Builds the input from the transcript, stores the request's start, and sends it to a new guest.
// An input the model API refused is never sent again. An overflow is stored and left to the
// caller, which compacts.
export async function runTurnRequest(loop: LoopStep): Promise<TurnRequestEnd> {
  const built = buildInput(collectTranscript(loop.records));

  invariant(built.status === 'ready', `the loop step built no input: ${built.status}`);

  const serialized = serializeInput(built.input);
  const inputHash = hashText(serialized);
  const refused = pickRefusedDetail(loop.records, inputHash);

  if (refused !== null) {
    throw buildRefusedError(loop, refused.detail);
  }

  if (NIXIE_TEST_BUILD) {
    await waitAtLoopPoint(loop, 'loop.request.before');
  }

  const sent = await runModelRequest(loop, {
    purpose: 'turn',
    input: built.input,
    serialized,
    inputHash,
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

  throw buildFailedRequestError(loop, end.frame);
}
