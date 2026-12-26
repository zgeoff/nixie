import { CREDENTIAL_STAND_IN } from '@heynixie/wire';
import { parseGuestFrame } from '../protocol/parse-guest-frame.ts';
import { parseHostFrame } from '../protocol/parse-host-frame.ts';
import type { GuestFrame, HostFrame } from '../protocol/types.ts';
import type { SendRequest } from '../types.ts';
import { streamModelAnswer } from './stream-model-answer.ts';

export interface ModelGuestIO {
  // each host frame, parsed from JSON
  readonly frames: AsyncIterable<unknown>;
  readonly write: (frame: GuestFrame) => Promise<void>;
  readonly send: SendRequest;
}

// Serves the host's requests, several at once, until the host closes its side. A frame it can't
// read, or a write that fails, aborts every open request and rejects, so the guest exits and the
// host sees a closed channel.
export async function runModelGuest(io: ModelGuestIO): Promise<void> {
  const open = new Map<number, AbortController>();
  const answering = new Set<Promise<void>>();

  const writer = makeFrameWriter(io.write);
  const frames = io.frames[Symbol.asyncIterator]();

  try {
    while (true) {
      const next = await readNextFrame(frames, writer.failed);

      if (next.done === true) {
        break;
      }

      const frame = parseHostFrame(next.value);

      if (frame === null) {
        throw new Error("the host sent a frame the guest can't read");
      }

      if (frame.type === 'abort') {
        open.get(frame.request)?.abort();
        continue;
      }

      if (open.has(frame.request)) {
        throw new Error(`the host sent request ${frame.request} while it is open`);
      }

      const abort = new AbortController();

      open.set(frame.request, abort);

      const answered = runAnswer(frame, { io, writer, signal: abort.signal }, () => {
        open.delete(frame.request);
        answering.delete(answered);
      });

      answering.add(answered);
    }

    await Promise.race([Promise.all(answering), writer.failed]);
  } catch (error) {
    for (const abort of open.values()) {
      abort.abort();
    }

    void closeFrames(frames);
    throw error;
  }
}

interface FrameWriter {
  readonly write: (frame: GuestFrame) => Promise<void>;

  // rejects with the first failed write, and never resolves
  readonly failed: Promise<never>;
}

// Two answers can stream at once, so each frame waits for the one before it and no two interleave.
// After a write fails, later frames write nothing.
function makeFrameWriter(write: (frame: GuestFrame) => Promise<void>): FrameWriter {
  const failure = Promise.withResolvers<never>();
  let isFailed = false;
  let previous: Promise<void> = Promise.resolve();

  void ignoreRejection(failure.promise);

  const writeAfter = async (before: Promise<void>, frame: GuestFrame): Promise<void> => {
    await before;

    if (isFailed) {
      return;
    }

    try {
      await write(frame);
    } catch (error) {
      isFailed = true;

      failure.reject(error);
    }
  };

  return {
    failed: failure.promise,
    write: (frame) => {
      previous = writeAfter(previous, frame);

      return previous;
    },
  };
}

// The run reads the failure through a race, so a rejection no race reads is no error.
async function ignoreRejection(failure: Promise<never>): Promise<void> {
  try {
    await failure;
  } catch {
    // read through the run's race
  }
}

// A promise that never settles keeps the value of every race it was in, and a frame holds each picture of
// its request, so the race itself settles with nothing.
async function readNextFrame(
  frames: AsyncIterator<unknown>,
  failed: Promise<never>,
): Promise<IteratorResult<unknown, unknown>> {
  const read: { next: IteratorResult<unknown, unknown> } = { next: { done: true, value: null } };

  const readFrame = async (): Promise<void> => {
    read.next = await frames.next();
  };

  await Promise.race([readFrame(), failed]);

  return read.next;
}

type RequestFrame = Extract<HostFrame, { type: 'request' }>;

interface AnswerPlan {
  readonly io: ModelGuestIO;
  readonly writer: FrameWriter;
  readonly signal: AbortSignal;
}

async function runAnswer(frame: RequestFrame, plan: AnswerPlan, onEnd: () => void): Promise<void> {
  try {
    await writeAnswer(frame, plan);
  } finally {
    onEnd();
  }
}

async function writeAnswer(frame: RequestFrame, plan: AnswerPlan): Promise<void> {
  try {
    const events = streamModelAnswer(frame.profile, frame.body, plan.io.send, plan.signal);

    for await (const event of events) {
      await plan.writer.write(pickSafeFrame({ ...event, request: frame.request }));
    }
  } catch (error) {
    const detail = `the guest failed: ${error instanceof Error ? error.message : String(error)}`;

    await plan.writer.write(
      pickSafeFrame({ kind: 'failed', error: 'sandbox', detail, request: frame.request }),
    );
  }
}

// No frame that holds the stand-in or that the host would refuse leaves the guest. A failure the API
// sent keeps its kind, so an auth failure still waits for the owner. A stand-in split across two
// deltas still goes out; the stand-in is public, so nothing secret leaks.
function pickSafeFrame(frame: GuestFrame): GuestFrame {
  const text = JSON.stringify(frame);

  if (text.includes(CREDENTIAL_STAND_IN)) {
    return {
      kind: 'failed',
      error: frame.kind === 'failed' ? frame.error : 'sandbox',
      detail: 'the guest held back an answer that holds the stand-in credential',
      request: frame.request,
    };
  }

  if (parseGuestFrame(JSON.parse(text)) === null) {
    return {
      kind: 'failed',
      error: 'sandbox',
      detail: 'the guest built an answer the host would refuse',
      request: frame.request,
    };
  }

  return frame;
}

// The read may wait on stdin for ever, so the run stops reading without waiting for it.
async function closeFrames(frames: AsyncIterator<unknown>): Promise<void> {
  try {
    await frames.return?.();
  } catch {
    // the input failed as it closed, and the run has already rejected
  }
}
