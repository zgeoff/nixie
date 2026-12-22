import { withWriteTransaction } from '@heynixie/log/records';
import type { MemoryKillRead } from '@heynixie/sandbox';
import type { FrameInput, LoopHostFrame, ModelInput } from '@heynixie/wire/loop';
import { ignoreRejection } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { buildBoundedGuest } from './build-bounded-guest';
import { buildLoopStepError } from './build-loop-step-error';
import { pickFrameOverflow } from './pick-frame-overflow';
import { pickMemoryKillEnd } from './pick-memory-kill-end';
import { probeStepCut } from './probe-step-cut';
import { resolveBeforeAbort } from './resolve-before-abort';
import type { RequestEnd, RequestWatch } from './run-loop-request';
import { runLoopRequest } from './run-loop-request';
import { SandboxAbandonedError } from './sandbox-abandoned-error';
import { StepCutError } from './step-cut-error';
import { toFrameInput } from './to-frame-input';
import type { LoopGuest, LoopStep } from './types';
import { waitAtLoopPoint } from './wait-at-loop-point';
import type { RequestStart } from './write-request-start';
import { writeRequestStart } from './write-request-start';

export interface ModelRequest {
  readonly purpose: RequestStart['purpose'];
  readonly input: ModelInput;

  // the hash of the input as serializeInput gives it
  readonly inputHash: string;

  // the bytes in base64 of each image the input sends, in the order of its image blocks
  readonly images: readonly string[];

  // the input as the guest's frame holds it, when the caller built it and checked its size already
  readonly frame?: FrameInput;
}

export interface SentRequest {
  // the sequence of its model.request_started
  readonly request: number;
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
    profile: run.turnProfile,
    input: model.frame ?? toFrameInput(model.input, model.images),
  };

  if (model.frame === undefined) {
    requireFrameWithinLimit(loop, body.input);
  }

  const request = await writeRequestStart(loop, {
    purpose: model.purpose,
    inputHash: model.inputHash,
  });

  if (NIXIE_TEST_BUILD && model.purpose === 'turn') {
    await waitAtLoopPoint(loop, 'loop.request.stored');
  }

  const input = loop.step.input;

  const log = (event: string, fields: Readonly<Record<string, string | number>>) => {
    loop.step.run.log(event, { taskID: input.taskID, ...fields }, 'warn');
  };

  // read beside the guest's start, and done before the request goes, so no kill of this request
  // falls before it
  const killsBefore = readSandboxMemoryKills(loop);

  const started = await startRequestGuest(loop, log);

  if (started.guest === null) {
    return { request, end: buildNoGuestEnd(started.error) };
  }

  const guest = bindGuestStop(loop, started.guest, log);
  const frame = { type: 'request' as const, request, ...body };

  const before = await killsBefore;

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

  return { request, end: await resolveMemoryKillEnd(loop, end, before) };
}

function requireFrameWithinLimit(loop: LoopStep, input: FrameInput): void {
  const over = pickFrameOverflow(loop, { profile: loop.step.run.turnProfile, input });

  if (over !== null) {
    throw buildLoopStepError(loop, 'frame_over_limit', {
      isWaitingForOwner: true,
      isFinal: true,
      causeText: `This request holds ${String(over.frameBytes)} bytes, more than the ${String(over.limitBytes)} bytes the guest reads in one frame, so nixie sent nothing.`,
    });
  }
}

const memoryKillReadMs = 2000;

function readSandboxMemoryKills(loop: LoopStep): Promise<MemoryKillRead> {
  return loop.step.run.sandbox.readMemoryKills(AbortSignal.timeout(memoryKillReadMs));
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
      ignoreRejection(
        bindGuestStop(loop, late.guest, log).stop(),
        'a failed stop is logged and retires the sandbox',
      );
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

type RequestFrame = Extract<LoopHostFrame, { type: 'request' }>;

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

async function resolveMemoryKillEnd(
  loop: LoopStep,
  end: RequestEnd,
  before: MemoryKillRead,
): Promise<RequestEnd> {
  if (end.kind !== 'guest_failed' || before.kind !== 'count') {
    return end;
  }

  const after = await readSandboxMemoryKills(loop);

  return pickMemoryKillEnd(end, before, after, loop.step.run.sandbox.spec.limits.memoryMiB);
}
