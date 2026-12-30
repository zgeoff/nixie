import { CREDENTIAL_STAND_IN } from '@heynixie/wire';
import { parseProviderEvent } from '../host/parse-provider-event.ts';
import { parseHostFrame } from '../protocol/parse-host-frame.ts';
import type { HostFrame } from '../protocol/types.ts';
import type { ModelEvent, SendRequest } from '../types.ts';
import { streamModelAnswer } from './stream-model-answer.ts';

export interface ModelGuestIO {
  // each host frame, parsed from JSON
  readonly frames: AsyncIterable<unknown>;
  readonly write: (event: ModelEvent) => Promise<void>;
  readonly send: SendRequest;
}

// Serves the host's one request until the host closes its side. A frame it can't read, or a write
// that fails, aborts the request and rejects, so the guest exits and the host sees a closed channel.
export async function runModelGuest(io: ModelGuestIO): Promise<void> {
  const frames = io.frames[Symbol.asyncIterator]();

  const abort = new AbortController();

  try {
    const first = await frames.next();

    if (first.done === true) {
      return;
    }

    const frame = parseHostFrame(first.value);

    if (frame?.type !== 'request') {
      throw buildFrameError();
    }

    await Promise.all([
      writeAnswer(frame, io, abort.signal),
      readAborts(frames, () => {
        abort.abort();
      }),
    ]);
  } catch (error) {
    abort.abort();
    void closeFrames(frames);
    throw error;
  }
}

function buildFrameError(): Error {
  return new Error("the host sent a frame the guest can't read");
}

type RequestFrame = Extract<HostFrame, { type: 'request' }>;

async function writeAnswer(
  frame: RequestFrame,
  io: ModelGuestIO,
  signal: AbortSignal,
): Promise<void> {
  for await (const event of streamSafeEvents(frame, io.send, signal)) {
    await io.write(event);
  }
}

async function* streamSafeEvents(
  frame: RequestFrame,
  send: SendRequest,
  signal: AbortSignal,
): AsyncGenerator<ModelEvent> {
  try {
    for await (const event of streamModelAnswer(frame.profile, frame.body, send, signal)) {
      yield pickSafeEvent(event);
    }
  } catch (error) {
    const detail = `the guest failed: ${error instanceof Error ? error.message : String(error)}`;

    yield pickSafeEvent({ kind: 'failed', error: 'sandbox', detail });
  }
}

// No event that holds the stand-in or that the host would refuse leaves the guest. A failure the API
// sent keeps its kind, so an auth failure still waits for the owner. A stand-in split across two
// deltas still goes out; the stand-in is public, so nothing secret leaks.
function pickSafeEvent(event: ModelEvent): ModelEvent {
  const text = JSON.stringify(event);

  if (text.includes(CREDENTIAL_STAND_IN)) {
    return {
      kind: 'failed',
      error: event.kind === 'failed' ? event.error : 'sandbox',
      detail: 'the guest held back an answer that holds the stand-in credential',
    };
  }

  if (parseProviderEvent(JSON.parse(text)) === null) {
    return {
      kind: 'failed',
      error: 'sandbox',
      detail: 'the guest built an answer the host would refuse',
    };
  }

  return event;
}

// After its request the host sends only an abort.
async function readAborts(frames: AsyncIterator<unknown>, onAbort: () => void): Promise<void> {
  while (true) {
    const next = await frames.next();

    if (next.done === true) {
      return;
    }

    if (parseHostFrame(next.value)?.type !== 'abort') {
      throw buildFrameError();
    }

    onAbort();
  }
}

// The read may wait on stdin for ever, so the run stops reading without waiting for it.
async function closeFrames(frames: AsyncIterator<unknown>): Promise<void> {
  try {
    await frames.return?.();
  } catch {
    // the input failed as it closed, and the run has already rejected
  }
}
