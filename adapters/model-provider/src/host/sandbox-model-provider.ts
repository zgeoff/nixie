import type { Clock } from '@zgeoff/std';
import { parseGuestFrame } from '../protocol/parse-guest-frame.ts';
import type { HostFrame } from '../protocol/types.ts';
import type { ModelProvider, ProviderEvent, ProviderProfile, ProviderRequest } from '../types.ts';
import { resolveBeforeAbort } from './resolve-before-abort.ts';

// One running model guest, as a sandbox's spawn gives it: whole messages each way, framed by the
// sandbox. stop is safe to call twice.
export interface GuestChannel {
  readonly send: (message: Uint8Array) => Promise<void>;
  readonly messages: AsyncIterable<Uint8Array>;
  readonly stop: () => Promise<unknown>;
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
    stream: (request, signal) => streamFromGuest(plan, request, signal),
  };
}

const STOPPED_DETAIL = 'the request was stopped';

async function* streamFromGuest(
  plan: SandboxProviderPlan,
  request: ProviderRequest,
  signal: AbortSignal,
): AsyncGenerator<ProviderEvent> {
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
    yield buildFailure(`no provider guest started: ${started.value.detail}`);

    return;
  }

  const channel = started.value.channel;

  try {
    yield* readGuestAnswer(channel, { plan, request, signal });
  } finally {
    await stopWithinWait(channel, plan.clock);
  }
}

function buildFailure(detail: string): ProviderEvent {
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

interface GuestRequest {
  readonly plan: SandboxProviderPlan;
  readonly request: ProviderRequest;
  readonly signal: AbortSignal;
}

const REQUEST_NUMBER = 0;
const CLOSED_DETAIL = 'the provider guest closed its channel before it answered';

// Streams the guest's events until its end frame. On an abort it sends the abort frame without
// waiting for it to leave, and waits at most ABORT_WAIT_MS for the end frame, whose usage it keeps.
async function* readGuestAnswer(
  channel: GuestChannel,
  guest: GuestRequest,
): AsyncGenerator<ProviderEvent> {
  const reader = makeFrameReader(channel);

  // the abort may have come while the guest started
  if (guest.signal.aborted) {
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
    yield buildFailure(CLOSED_DETAIL);

    return;
  }

  while (sent.kind === 'value') {
    const read = await resolveBeforeAbort(reader.read(), guest.signal);

    if (read.kind === 'aborted') {
      break;
    }

    reader.take();

    const step = pickStep(read.value);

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

const DECODER = new TextDecoder();

interface Step {
  readonly event: ProviderEvent;
  readonly isEnd: boolean;
}

function pickStep(read: FrameRead): Step {
  if (read.done === 'broken') {
    return {
      event: buildFailure(`the provider guest's channel failed: ${read.detail}`),
      isEnd: true,
    };
  }

  if (read.done === true) {
    return { event: buildFailure(CLOSED_DETAIL), isEnd: true };
  }

  const frame = parseGuestFrame(parseJSON(DECODER.decode(read.value)));

  if (frame === null || frame.request !== REQUEST_NUMBER) {
    return { event: buildFailure('the provider guest sent a frame the host refused'), isEnd: true };
  }

  const { request: _request, ...event } = frame;

  return { event, isEnd: event.kind === 'answer' || event.kind === 'failed' };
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
): Promise<ProviderEvent> {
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
function toStoppedEvent(event: ProviderEvent): ProviderEvent {
  const usage = event.kind === 'answer' || event.kind === 'failed' ? event.usage : undefined;

  return { ...buildFailure(STOPPED_DETAIL), ...(usage === undefined ? {} : { usage }) };
}
