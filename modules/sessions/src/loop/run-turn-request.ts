import {
  buildInput,
  countInputBytes,
  modelRequestStartedCodec,
  serializeInput,
} from '@heynixie/models';
import type { FrameInput, LoopHostFrame, ModelInput } from '@heynixie/wire/loop';
import invariant from 'tiny-invariant';
import { buildBoundedGuest } from './build-bounded-guest';
import { buildFailedRequestError } from './build-failed-request-error';
import { buildLoopStepError } from './build-loop-step-error';
import { buildRefusedError } from './build-refused-error';
import { collectTranscript } from './collect-transcript';
import { hashText } from './hash-text';
import { pickRefusedDetail } from './pick-refused-detail';
import { pickRequestEstimate } from './pick-request-estimate';
import { resolveBeforeAbort } from './resolve-before-abort';
import { runLoopAnswer } from './run-loop-answer';
import type { RequestEnd, RequestWatch } from './run-loop-request';
import { runLoopRequest } from './run-loop-request';
import type { LoopGuest, LoopStep } from './types';
import { waitAtLoopPoint } from './wait-at-loop-point';
import { writeRequestEnd } from './write-request-end';
import { writeStepRecords } from './write-step-records';

// Builds the input from the transcript, stores the request's start, and sends it to a new guest.
// An input the model API refused is never sent again.
export async function runTurnRequest(loop: LoopStep): Promise<void> {
  const built = buildInput(collectTranscript(loop.records));

  invariant(built.status === 'ready', `the loop step built no input: ${built.status}`);

  const serialized = serializeInput(built.input);
  const inputHash = hashText(serialized);
  const inputBytes = countInputBytes(serialized);
  const refused = pickRefusedDetail(loop.records, inputHash);

  if (refused !== null) {
    throw buildRefusedError(loop, refused.detail);
  }

  if (NIXIE_TEST_BUILD) {
    await waitAtLoopPoint(loop, 'loop.request.before');
  }

  const request = await writeRequestStart(loop, inputHash, inputBytes);

  if (NIXIE_TEST_BUILD) {
    await waitAtLoopPoint(loop, 'loop.request.stored');
  }

  const input = loop.step.input;

  const log = (event: string, fields: Readonly<Record<string, string | number>>) => {
    loop.step.run.log(event, { taskID: input.taskID, ...fields }, 'warn');
  };

  const started = await startRequestGuest(loop, { request, inputBytes });

  const guest = buildBoundedGuest(started, { clock: loop.step.run.context.clock, log });

  const frame = {
    type: 'request' as const,
    request,
    profile: loop.loop.profile,
    input: toFrameInput(built.input),
  };

  const end = await runGuestRequest(guest, frame, {
    interrupt: input.interrupt,
    stop: loop.step.signal,
    afterSend: async () => {
      if (NIXIE_TEST_BUILD) {
        await waitAtLoopPoint(loop, 'loop.request.sent');
      }
    },
    log,
  });

  await runRequestEnd(loop, { request, inputBytes }, end);
}

async function writeRequestStart(
  loop: LoopStep,
  inputHash: string,
  inputBytes: number,
): Promise<number> {
  const run = loop.step.run;

  const payload = modelRequestStartedCodec.parse({
    ...run.model,
    purpose: 'turn',
    stepKey: loop.step.input.stepKey,
    inputHash,
    inputBytes,
  });

  const written = await writeStepRecords(loop, [
    {
      kind: modelRequestStartedCodec.kind,
      definitions: run.context.definitions(),
      payload: modelRequestStartedCodec.encode(payload),
    },
  ]);

  const [started] = written ?? [];

  invariant(started !== undefined, 'the request record was not written');

  return started.sequence;
}

interface SentRequest {
  readonly request: number;
  readonly inputBytes: number;
}

// A guest that never starts answers nothing, so the request ends as one whose channel closed. A stop
// stores nothing more and leaves no wait for the start, and a guest that starts after it is stopped.
async function startRequestGuest(loop: LoopStep, sent: SentRequest): Promise<LoopGuest> {
  const stop = loop.step.signal;

  const started = await resolveBeforeAbort(resolveGuestStart(loop), stop, (late) => {
    void late.guest?.stop();
  });

  if (started.kind === 'aborted') {
    stop.throwIfAborted();
  }

  invariant(started.kind === 'value', 'a guest start gives way only to a stop');

  if (started.value.guest !== null) {
    return started.value.guest;
  }

  const error = started.value.error;

  await writeRequestEnd(loop, sent.request, {
    outcome: 'failed',
    error: 'guest',
    usage: pickRequestEstimate(collectTranscript(loop.records), sent.inputBytes),
    isEstimated: true,
    detail: `no guest started: ${error instanceof Error ? error.message : String(error)}`,
  });

  throw buildLoopStepError(loop, 'guest', { isWaitingForOwner: false });
}

type GuestStart =
  | { readonly guest: LoopGuest; readonly error: null }
  | { readonly guest: null; readonly error: unknown };

async function resolveGuestStart(loop: LoopStep): Promise<GuestStart> {
  try {
    return { guest: await loop.loop.startGuest(), error: null };
  } catch (error) {
    return { guest: null, error };
  }
}

// The loop step stores no image yet, so each block it sends is text.
function toFrameInput(input: ModelInput): FrameInput {
  const messages = input.messages.map((message) => {
    if (message.role === 'assistant') {
      return message;
    }

    const content = message.content.map((block) => {
      invariant(block.type === 'text', 'the loop step sends no image');

      return block;
    });

    return { ...message, content };
  });

  return { ...input, messages };
}

type RequestFrame = Extract<LoopHostFrame, { type: 'request' }>;

// The guest answers one request and the host runs every tool, so the guest stops as soon as the
// request ends, before its answer is stored or a call runs, and a stalled tool spends nothing. The
// stop waits at most abortWaitMs, once for the guest whichever caller stopped it first.
async function runGuestRequest(
  guest: LoopGuest,
  frame: RequestFrame,
  watch: RequestWatch,
): Promise<RequestEnd> {
  try {
    return await runLoopRequest(guest, frame, watch);
  } finally {
    await guest.stop();
  }
}

async function runRequestEnd(loop: LoopStep, sent: SentRequest, end: RequestEnd): Promise<void> {
  const estimate = pickRequestEstimate(collectTranscript(loop.records), sent.inputBytes);

  if (end.kind === 'answer') {
    await runLoopAnswer(loop, sent.request, end.frame, estimate);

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
