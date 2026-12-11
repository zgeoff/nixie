import { countInputBytes, modelRequestStartedCodec, serializeInput } from '@heynixie/models';
import type { FaultPointID } from '@heynixie/tasks/runner';
import type { FrameInput, LoopHostFrame, ModelInput } from '@heynixie/wire/loop';
import invariant from 'tiny-invariant';
import { buildBoundedGuest } from './build-bounded-guest';
import { buildLoopStepError } from './build-loop-step-error';
import { collectTranscript } from './collect-transcript';
import { hashText } from './hash-text';
import { pickRequestEstimate } from './pick-request-estimate';
import { resolveBeforeAbort } from './resolve-before-abort';
import type { RequestEnd, RequestWatch } from './run-loop-request';
import { runLoopRequest } from './run-loop-request';
import type { LoopGuest, LoopStep } from './types';
import { waitAtLoopPoint } from './wait-at-loop-point';
import { writeRequestEnd } from './write-request-end';
import { writeStepRecords } from './write-step-records';

export interface ModelRequest {
  readonly purpose: 'turn' | 'compaction';
  readonly input: ModelInput;

  // the fault point once the request frame has gone
  readonly sentPoint: FaultPointID;
}

export interface SentRequest {
  // the sequence of its model.request_started
  readonly request: number;
  readonly inputBytes: number;
}

export interface ModelRequestEnd extends SentRequest {
  readonly end: RequestEnd;
}

// Stores the request's start, and sends it to a new guest. The guest stops once the request ends,
// before anything of its end is stored.
export async function runModelRequest(
  loop: LoopStep,
  model: ModelRequest,
): Promise<ModelRequestEnd> {
  const serialized = serializeInput(model.input);
  const inputBytes = countInputBytes(serialized);

  const request = await writeRequestStart(loop, {
    purpose: model.purpose,
    inputHash: hashText(serialized),
    inputBytes,
  });

  if (NIXIE_TEST_BUILD && model.purpose === 'turn') {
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
    input: toFrameInput(model.input),
  };

  const end = await runGuestRequest(guest, frame, {
    interrupt: input.interrupt,
    stop: loop.step.signal,
    afterSend: async () => {
      if (NIXIE_TEST_BUILD) {
        await waitAtLoopPoint(loop, model.sentPoint);
      }
    },
    log,
  });

  return { request, inputBytes, end };
}

interface RequestStart {
  readonly purpose: ModelRequest['purpose'];
  readonly inputHash: string;
  readonly inputBytes: number;
}

async function writeRequestStart(loop: LoopStep, start: RequestStart): Promise<number> {
  const run = loop.step.run;

  const payload = modelRequestStartedCodec.parse({
    ...run.model,
    ...start,
    stepKey: loop.step.input.stepKey,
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
