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
import type { RequestEnd } from './run-loop-request';
import type { SentRequest } from './run-model-request';
import { runModelRequest } from './run-model-request';
import type { LoopStep } from './types';
import { waitAtLoopPoint } from './wait-at-loop-point';
import { writeRequestEnd } from './write-request-end';

// Builds the input from the transcript, stores the request's start, and sends it to a new guest.
// An input the model API refused is never sent again.
export async function runTurnRequest(loop: LoopStep): Promise<void> {
  const built = buildInput(collectTranscript(loop.records));

  invariant(built.status === 'ready', `the loop step built no input: ${built.status}`);

  const inputHash = hashText(serializeInput(built.input));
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
    sentPoint: 'loop.request.sent',
  });

  await runRequestEnd(loop, sent, sent.end);
}

async function runRequestEnd(loop: LoopStep, sent: SentRequest, end: RequestEnd): Promise<void> {
  const estimate = pickRequestEstimate(collectTranscript(loop.records), sent.inputBytes);

  if (end.kind === 'answer') {
    await runLoopAnswer(loop, sent.request, end.frame);

    return;
  }

  if (end.kind === 'aborted') {
    await writeRequestEnd(loop, sent.request, {
      outcome: 'aborted',
      usage: end.usage ?? estimate,
      ...(end.usage === null ? { isEstimated: true } : {}),
    });

    return;
  }

  if (end.kind === 'guest_failed') {
    await writeRequestEnd(loop, sent.request, {
      outcome: 'failed',
      error: 'guest',
      usage: end.usage ?? estimate,
      ...(end.usage === null ? { isEstimated: true } : {}),
      detail: end.detail,
    });

    throw buildLoopStepError(loop, 'guest', { isWaitingForOwner: false });
  }

  await writeRequestEnd(loop, sent.request, {
    outcome: 'failed',
    error: end.frame.error,
    usage: end.frame.usage ?? estimate,
    ...(end.frame.usage === undefined ? { isEstimated: true } : {}),
    detail: end.frame.detail,
  });

  if (NIXIE_TEST_BUILD) {
    await waitAtLoopPoint(loop, 'loop.request.failed');
  }

  throw buildFailedRequestError(loop, end.frame);
}
