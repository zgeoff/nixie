import type { Clock } from '@zgeoff/std';
import { parseGuestFrame } from '../protocol/parse-guest-frame.ts';
import type { HostFrame } from '../protocol/types.ts';
import type {
  MemoryKillRead,
  ModelEvent,
  ModelProvider,
  ModelRequest,
  ProviderProfile,
} from '../types.ts';
import { pickMemoryKillEnd } from './pick-memory-kill-end.ts';
import { resolveBeforeAbort } from './resolve-before-abort.ts';
import { toPriceableEvent } from './to-priceable-event.ts';

export interface GuestMemory {
  readonly limitMiB: number;

  // the kill count the sandbox read as it started this guest, so no request waits on a read of its own
  readonly killsBefore: Promise<MemoryKillRead>;
  readonly readKills: (signal: AbortSignal) => Promise<MemoryKillRead>;
}

// One running model guest, as a sandbox's spawn gives it: whole messages each way, framed by the
// sandbox. stop is safe to call twice.
export interface GuestChannel {
  readonly send: (message: Uint8Array) => Promise<void>;
  readonly messages: AsyncIterable<Uint8Array>;
  readonly stop: () => Promise<unknown>;

  // the guest's sandbox, when it counts the processes its memory limit killed
  readonly memory?: GuestMemory;
}

export interface SandboxProviderPlan {
  readonly profile: ProviderProfile;
  readonly clock: Clock;

  // starts a fresh model guest in a sandbox whose broker holds the profile's credential
  readonly startGuest: () => Promise<GuestChannel>;
}

// The production provider: each request runs in a fresh guest, which reads the provider's stream
// with only the stand-in. The host checks every frame, and stops the guest once the request ends.
// No wait on the guest outlasts an abort by more than ABORT_WAIT_MS, so a stuck guest holds nothing.
export function sandboxModelProvider(plan: SandboxProviderPlan): ModelProvider {
  return {
    stream: (request, signal) => streamPriceable(plan, request, signal),
  };
}

async function* streamPriceable(
  plan: SandboxProviderPlan,
  request: ModelRequest,
  signal: AbortSignal,
): AsyncGenerator<ModelEvent> {
  for await (const event of streamFromGuest(plan, request, signal)) {
    yield toPriceableEvent(event, plan.profile);
  }
}

const STOPPED_DETAIL = 'the request was stopped';

async function* streamFromGuest(
  plan: SandboxProviderPlan,
  request: ModelRequest,
  signal: AbortSignal,
): AsyncGenerator<ModelEvent> {
  if (signal.aborted) {
    yield buildFailure(STOPPED_DETAIL);

    return;
  }

  // a guest that starts after the abort is stopped at once, and takes no request
  const started = await resolveBeforeAbort(startGuest(plan), signal, (late) => {
    if (late.kind === 'started') {
      void stopWithinWait(late.channel, plan.clock);
    }
  });

  if (started.kind === 'aborted') {
    yield buildFailure(STOPPED_DETAIL);

    return;
  }

  if (started.value.kind === 'failed') {
    yield buildGuestFailure(`no provider guest started: ${started.value.detail}`);

    return;
  }

  const channel = started.value.channel;

  try {
    yield* readGuestAnswer(channel, { plan, request, signal });
  } finally {
    await stopWithinWait(channel, plan.clock);
  }
}

function buildFailure(detail: string): ModelEvent {
  return { kind: 'failed', error: 'unknown', detail };
}

type GuestStart =
  | { readonly kind: 'started'; readonly channel: GuestChannel }
  | { readonly kind: 'failed'; readonly detail: string };

async function startGuest(plan: SandboxProviderPlan): Promise<GuestStart> {
  try {
    return { kind: 'started', channel: await plan.startGuest() };
  } catch (error) {
    return { kind: 'failed', detail: readMessage(error) };
  }
}

function readMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// v1 gave a guest this long to end a request after the abort, and to stop.
const ABORT_WAIT_MS = 5000;

// The guest's own stop may never end, so the request waits for it at most ABORT_WAIT_MS. The
// sandbox removes a guest whose stop it abandoned.
async function stopWithinWait(channel: GuestChannel, clock: Clock): Promise<void> {
  const limit = new AbortController();

  await Promise.race([stopQuietly(channel), clock.sleep(ABORT_WAIT_MS, limit.signal)]);

  limit.abort();
}

async function stopQuietly(channel: GuestChannel): Promise<void> {
  try {
    await channel.stop();
  } catch {
    // the sandbox reports a failed stop; the request has ended either way
  }
}

// The guest failed on its own, before any stop, so the loop counts it toward its limit on requests in
// a row that end unanswered.
function buildGuestFailure(detail: string): ModelEvent {
  return { kind: 'failed', error: 'guest', detail };
}

interface GuestRequest {
  readonly plan: SandboxProviderPlan;
  readonly request: ModelRequest;
  readonly signal: AbortSignal;
}

const REQUEST_NUMBER = 0;
const CLOSED_DETAIL = 'the provider guest closed its channel before it answered';

// Streams the guest's events until its end frame. On an abort it sends the abort frame without
// waiting for it to leave, and waits at most ABORT_WAIT_MS for the end frame, whose usage it keeps.
async function* readGuestAnswer(
  channel: GuestChannel,
  guest: GuestRequest,
): AsyncGenerator<ModelEvent> {
  const reader = makeFrameReader(channel);

  // the abort may have come while the guest started
  if (guest.signal.aborted) {
    yield buildFailure(STOPPED_DETAIL);

    return;
  }

  // the sandbox outlives the guest and counts earlier kills, so the count from before the request
  // decides whether this guest was killed
  const before = await resolveBeforeAbort(readKillsBefore(channel, guest.plan.clock), guest.signal);

  // a stop that came while the count was read sends nothing, so no request reaches the provider
  if (before.kind === 'aborted' || guest.signal.aborted) {
    yield buildFailure(STOPPED_DETAIL);

    return;
  }

  const requestFrame: HostFrame = {
    type: 'request',
    request: REQUEST_NUMBER,
    profile: guest.plan.profile,
    body: guest.request,
  };

  const sent = await resolveBeforeAbort(sendFrame(channel, requestFrame), guest.signal);

  if (sent.kind === 'value' && !sent.value) {
    yield await resolveMemoryKillEnd(channel, buildGuestFailure(CLOSED_DETAIL), before.value);

    return;
  }

  while (sent.kind === 'value') {
    const read = await resolveBeforeAbort(reader.read(), guest.signal);

    if (read.kind === 'aborted') {
      break;
    }

    reader.take();

    const step = pickStep(read.value);

    if (step.isGuestFailure) {
      yield await resolveMemoryKillEnd(channel, step.event, before.value);

      return;
    }

    yield step.event;

    if (step.isEnd) {
      return;
    }
  }

  yield await readAbortEnd(channel, reader, guest.plan.clock);
}

// A channel that broke on a read ends the request as a failure of the guest.
type FrameRead = IteratorResult<Uint8Array> | { readonly done: 'broken'; readonly detail: string };

interface FrameReader {
  readonly read: () => Promise<FrameRead>;
  readonly take: () => void;
}

// One read of the channel stays pending across an abort, so the frame it gets is never lost.
function makeFrameReader(channel: GuestChannel): FrameReader {
  const iterator = channel.messages[Symbol.asyncIterator]();
  const state: { pending: Promise<FrameRead> | null } = { pending: null };

  return {
    read: () => {
      state.pending ??= readNextFrame(iterator);

      return state.pending;
    },
    take: () => {
      state.pending = null;
    },
  };
}

async function readNextFrame(iterator: AsyncIterator<Uint8Array>): Promise<FrameRead> {
  try {
    return await iterator.next();
  } catch (error) {
    return { done: 'broken', detail: readMessage(error) };
  }
}

async function readKillsBefore(channel: GuestChannel, clock: Clock): Promise<MemoryKillRead> {
  if (channel.memory === undefined) {
    return { kind: 'unsupported' };
  }

  const limit = new AbortController();

  try {
    return await Promise.race([
      settleKillRead(channel.memory.killsBefore),
      waitForReadLimit(clock, limit.signal),
    ]);
  } finally {
    limit.abort();
  }
}

async function settleKillRead(read: Promise<MemoryKillRead>): Promise<MemoryKillRead> {
  try {
    return await read;
  } catch {
    return { kind: 'failed' };
  }
}

// v1 gave each read of the kill count this long.
const MEMORY_READ_MS = 2000;

async function waitForReadLimit(clock: Clock, signal: AbortSignal): Promise<MemoryKillRead> {
  await clock.sleep(MEMORY_READ_MS, signal);

  return { kind: 'failed' };
}

const ENCODER = new TextEncoder();

// A guest that can't take a frame answers nothing, as one that closes its channel.
async function sendFrame(channel: GuestChannel, frame: HostFrame): Promise<boolean> {
  try {
    await channel.send(ENCODER.encode(JSON.stringify(frame)));

    return true;
  } catch {
    return false;
  }
}

async function resolveMemoryKillEnd(
  channel: GuestChannel,
  end: ModelEvent,
  before: MemoryKillRead,
): Promise<ModelEvent> {
  if (channel.memory === undefined || before.kind !== 'count') {
    return end;
  }

  const after = await readMemoryKills(channel);

  return pickMemoryKillEnd(end, before, after, channel.memory.limitMiB);
}

async function readMemoryKills(channel: GuestChannel): Promise<MemoryKillRead> {
  if (channel.memory === undefined) {
    return { kind: 'unsupported' };
  }

  try {
    return await channel.memory.readKills(AbortSignal.timeout(MEMORY_READ_MS));
  } catch {
    return { kind: 'failed' };
  }
}

const DECODER = new TextDecoder();

interface Step {
  readonly event: ModelEvent;
  readonly isEnd: boolean;

  // true when the guest failed on its own: its channel closed or broke before its end frame, or it
  // sent a frame the host refused
  readonly isGuestFailure: boolean;
}

function pickStep(read: FrameRead): Step {
  if (read.done === 'broken') {
    return {
      event: buildGuestFailure(`the provider guest's channel failed: ${read.detail}`),
      isEnd: true,
      isGuestFailure: true,
    };
  }

  if (read.done === true) {
    return { event: buildGuestFailure(CLOSED_DETAIL), isEnd: true, isGuestFailure: true };
  }

  const frame = parseGuestFrame(parseJSON(DECODER.decode(read.value)));

  if (frame === null || frame.request !== REQUEST_NUMBER) {
    return {
      event: buildGuestFailure('the provider guest sent a frame the host refused'),
      isEnd: true,
      isGuestFailure: true,
    };
  }

  const { request: _request, ...event } = frame;

  return {
    event,
    isEnd: event.kind === 'answer' || event.kind === 'failed',
    isGuestFailure: false,
  };
}

function parseJSON(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text);

    return parsed;
  } catch {
    return null;
  }
}

async function readAbortEnd(
  channel: GuestChannel,
  reader: FrameReader,
  clock: Clock,
): Promise<ModelEvent> {
  void sendFrame(channel, { type: 'abort', request: REQUEST_NUMBER });

  const deadline = new AbortController();

  void runDeadline(clock, deadline);

  try {
    while (true) {
      const read = await resolveBeforeAbort(reader.read(), deadline.signal);

      if (read.kind === 'aborted') {
        return buildFailure(
          `the provider guest did not end the request within ${ABORT_WAIT_MS} ms of the abort`,
        );
      }

      reader.take();

      const step = pickStep(read.value);

      if (step.isEnd) {
        return toStoppedEvent(step.event);
      }
    }
  } finally {
    deadline.abort();
  }
}

async function runDeadline(clock: Clock, deadline: AbortController): Promise<void> {
  await clock.sleep(ABORT_WAIT_MS, deadline.signal);

  deadline.abort();
}

// The request was stopped, so an answer that came anyway ends it as stopped, with its usage.
function toStoppedEvent(event: ModelEvent): ModelEvent {
  const usage = event.kind === 'answer' || event.kind === 'failed' ? event.usage : undefined;

  return { ...buildFailure(STOPPED_DETAIL), ...(usage === undefined ? {} : { usage }) };
}
