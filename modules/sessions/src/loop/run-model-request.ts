import { withWriteTransaction } from '@heynixie/log/records';
import { countInputBytes, modelRequestStartedCodec } from '@heynixie/models';
import type { TurnProfile } from '@heynixie/wire/guest';
import { hostFrameLimitBytes } from '@heynixie/wire/guest';
import type {
  FrameBlock,
  FrameInput,
  LoopHostFrame,
  LoopTurnProfile,
  ModelInput,
} from '@heynixie/wire/loop';
import invariant from 'tiny-invariant';
import { buildBoundedGuest } from './build-bounded-guest';
import { buildLoopStepError } from './build-loop-step-error';
import { countFrameBytes } from './count-frame-bytes';
import { probeStepCut } from './probe-step-cut';
import { resolveBeforeAbort } from './resolve-before-abort';
import type { RequestEnd, RequestWatch } from './run-loop-request';
import { runLoopRequest } from './run-loop-request';
import { SandboxAbandonedError } from './sandbox-abandoned-error';
import { StepCutError } from './step-cut-error';
import type { LoopGuest, LoopStep } from './types';
import { waitAtLoopPoint } from './wait-at-loop-point';
import { writeStepRecords } from './write-step-records';

export interface ModelRequest {
  readonly purpose: 'turn' | 'compaction';
  readonly input: ModelInput;

  // the input as serializeInput gives it, which the request's start counts, and its hash
  readonly serialized: string;
  readonly inputHash: string;

  // the bytes in base64 of each image the input sends, in the order of its image blocks
  readonly images: readonly string[];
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
  const sandboxID = loop.step.run.sandbox.id;

  if (loop.loop.isSandboxAbandoned(sandboxID)) {
    throw new SandboxAbandonedError(sandboxID);
  }

  const run = loop.step.run;

  const body = {
    profile: pickLoopTurnProfile(run.turnProfile),
    input: toFrameInput(model.input, model.images),
  };

  requireFrameWithinLimit(loop, body);

  const inputBytes = countInputBytes(model.serialized);

  const request = await writeRequestStart(loop, {
    purpose: model.purpose,
    inputHash: model.inputHash,
    inputBytes,
  });

  if (NIXIE_TEST_BUILD && model.purpose === 'turn') {
    await waitAtLoopPoint(loop, 'loop.request.stored');
  }

  const input = loop.step.input;

  const log = (event: string, fields: Readonly<Record<string, string | number>>) => {
    loop.step.run.log(event, { taskID: input.taskID, ...fields }, 'warn');
  };

  const started = await startRequestGuest(loop, log);

  if (started.guest === null) {
    return { request, inputBytes, end: buildNoGuestEnd(started.error) };
  }

  const guest = bindGuestStop(loop, started.guest, log);
  const frame = { type: 'request' as const, request, ...body };

  const end = await runGuestRequest(loop, guest, frame, {
    interrupt: input.interrupt,
    stop: loop.step.signal,
    afterSend: async () => {
      // the fault point's ID stays inside the guard, so the release bundle holds none
      if (NIXIE_TEST_BUILD) {
        const point = model.purpose === 'turn' ? 'loop.request.sent' : 'loop.compaction.sent';

        await waitAtLoopPoint(loop, point);
      }
    },
    log,
  });

  return { request, inputBytes, end };
}

// The run's turn profile, after the model gateway's route and a plan's login filled it. Only a
// harness with roles runs the loop step, and its turn profile is a loop profile.
function pickLoopTurnProfile(turnProfile: TurnProfile): LoopTurnProfile {
  invariant(
    turnProfile.harness === 'loop',
    `the loop step runs on a ${turnProfile.harness} profile`,
  );

  return turnProfile;
}

// The frame carries each image's bytes, in base64, in place of its digest.
function toFrameInput(input: ModelInput, images: readonly string[]): FrameInput {
  let next = 0;

  const messages = input.messages.map((message) => {
    if (message.role === 'assistant') {
      return message;
    }

    const content = message.content.map((block): FrameBlock => {
      if (block.type === 'text') {
        return block;
      }

      const data = images[next];

      invariant(data !== undefined, `the step read no bytes for image block ${String(next)}`);

      next += 1;

      return { type: 'image', mediaType: block.mediaType, data };
    });

    return { ...message, content };
  });

  return { ...input, messages };
}

type RequestFrame = Extract<LoopHostFrame, { type: 'request' }>;

// The guest's decoder refuses a frame past its limit, so the step sends no request whose frame
// passes it. The widest request number stands in for the one not stored yet, so the check bounds
// the frame that leaves.
function requireFrameWithinLimit(
  loop: LoopStep,
  body: Omit<RequestFrame, 'type' | 'request'>,
): void {
  const limitBytes = loop.loop.frameLimitBytes ?? hostFrameLimitBytes;

  const frameBytes = countFrameBytes({
    type: 'request',
    request: Number.MAX_SAFE_INTEGER,
    ...body,
  });

  if (frameBytes > limitBytes) {
    throw buildLoopStepError(loop, 'frame_over_limit', {
      isWaitingForOwner: true,
      isFinal: true,
      causeText: `This request holds ${String(frameBytes)} bytes, more than the ${String(limitBytes)} bytes the guest reads in one frame, so nixie sent nothing.`,
    });
  }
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

type GuestStart =
  | { readonly guest: LoopGuest; readonly error: null }
  | { readonly guest: null; readonly error: unknown };

type GuestLog = (event: string, fields: Readonly<Record<string, string | number>>) => void;

// A stop stores nothing more and leaves no wait for the start. It retires the sandbox at once, and
// a guest that starts after it is stopped through the same bounded stop, which nothing waits for.
async function startRequestGuest(loop: LoopStep, log: GuestLog): Promise<GuestStart> {
  const stop = loop.step.signal;

  const started = await resolveBeforeAbort(resolveGuestStart(loop), stop, (late) => {
    if (late.guest !== null) {
      void bindGuestStop(loop, late.guest, log).stop();
    }
  });

  // a spawn still pending can still start a guest in the sandbox, so the sandbox retires now
  if (started.kind === 'aborted') {
    loop.loop.removeSandbox(loop.step.run.sandbox);
    stop.throwIfAborted();
  }

  invariant(started.kind === 'value', 'a guest start gives way only to a stop');

  return started.value;
}

async function resolveGuestStart(loop: LoopStep): Promise<GuestStart> {
  try {
    const run = loop.step.run;

    return { guest: await loop.loop.startGuest(run.sandbox, run.command), error: null };
  } catch (error) {
    return { guest: null, error };
  }
}

// The guest behind a bounded stop. A stop that fails or never ends retires the step's sandbox.
function bindGuestStop(loop: LoopStep, guest: LoopGuest, log: GuestLog): LoopGuest {
  const run = loop.step.run;

  return buildBoundedGuest(guest, {
    clock: run.context.clock,
    log,
    onAbandoned: () => {
      loop.loop.removeSandbox(run.sandbox);
    },
  });
}

// A guest that never starts answers nothing, so the request ends as one whose channel closed.
function buildNoGuestEnd(error: unknown): RequestEnd {
  return {
    kind: 'guest_failed',
    detail: `no guest started: ${error instanceof Error ? error.message : String(error)}`,
    usage: null,
  };
}

// The guest answers one request and the host runs every tool, so the guest stops as soon as the
// request ends, before its answer is stored or a call runs, and a stalled tool spends nothing. The
// stop waits at most abortWaitMs, once for the guest whichever caller stopped it first.
async function runGuestRequest(
  loop: LoopStep,
  guest: LoopGuest,
  frame: RequestFrame,
  watch: RequestWatch,
): Promise<RequestEnd> {
  try {
    await requireReadyUncut(loop);

    return await runLoopRequest(guest, frame, watch);
  } finally {
    await guest.stop();
  }
}

// A forget can finish while the guest starts, and it aborts no signal of the step, so the step
// checks its cut once more, in a write transaction, before the input leaves.
async function requireReadyUncut(loop: LoopStep): Promise<void> {
  const isCut = await withWriteTransaction(loop.step.run.context.log.writer, (tx) =>
    probeStepCut(tx, loop),
  );

  if (isCut) {
    throw new StepCutError();
  }
}
