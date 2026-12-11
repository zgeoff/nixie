import { encodeFrame, hostFrameLimitBytes, makeFrameDecoder } from '@heynixie/wire/guest';
import type { LoopGuestFrame, LoopHostFrame, ModelAnswer } from '@heynixie/wire/loop';
import { loopHostFrameSchema } from '@heynixie/wire/loop';
import type { PickModelAdapter } from './types';

export interface LoopGuestIO {
  readonly input: AsyncIterable<Uint8Array>;
  readonly write: (bytes: Uint8Array) => Promise<void>;
  readonly pickAdapter: PickModelAdapter;
}

type RequestFrame = Extract<LoopHostFrame, { type: 'request' }>;

// Serves several requests at once. A frame that fails its schema rejects, and the caller exits,
// because the host turns a closed channel into a failed request.
export async function runLoopGuest(io: LoopGuestIO): Promise<void> {
  const open = new Map<number, AbortController>();
  const answering = new Set<Promise<void>>();

  const writeFrame = makeFrameWriter(io.write);

  const answerAndWrite = async (frame: RequestFrame, signal: AbortSignal): Promise<void> => {
    const answer = await answerRequest(frame, io.pickAdapter, signal);

    open.delete(frame.request);

    await writeFrame({ request: frame.request, ...answer });
  };

  try {
    for await (const frame of readHostFrames(io.input)) {
      if (frame.type === 'abort') {
        open.get(frame.request)?.abort();
        continue;
      }

      if (open.has(frame.request)) {
        throw new Error(`the host sent request ${frame.request} while it is open`);
      }

      const abort = new AbortController();

      open.set(frame.request, abort);

      const answered = answerAndWrite(frame, abort.signal);

      answering.add(answered);
      void removeWhenWritten(answering, answered);
    }
  } catch (error) {
    for (const abort of open.values()) {
      abort.abort();
    }

    throw error;
  }

  await Promise.all(answering);
}

const encoder = new TextEncoder();

// 2 answers can end at once, so each frame waits for the one before it, and no 2 frames interleave.
function makeFrameWriter(
  write: (bytes: Uint8Array) => Promise<void>,
): (frame: LoopGuestFrame) => Promise<void> {
  let previous: Promise<void> = Promise.resolve();

  return async (frame) => {
    const before = previous;
    const done = Promise.withResolvers<void>();

    previous = done.promise;

    await before;

    try {
      const bytes = encodeFrame(encoder.encode(JSON.stringify(frame)));

      await write(bytes);
    } finally {
      done.resolve();
    }
  };
}

async function answerRequest(
  frame: RequestFrame,
  pickAdapter: PickModelAdapter,
  signal: AbortSignal,
): Promise<ModelAnswer> {
  try {
    const adapter = pickAdapter(frame.profile);

    const answer = await adapter.request(frame.input, frame.profile, signal, frame.output);

    return signal.aborted ? toAbortedAnswer(answer) : answer;
  } catch (error) {
    return { type: 'failed', error: signal.aborted ? 'aborted' : 'guest', detail: String(error) };
  }
}

// The host aborted the request before the adapter answered, as an adapter that returns before it
// reads the signal does, so the answer is the abort's, with whatever usage the adapter measured.
function toAbortedAnswer(answer: ModelAnswer): ModelAnswer {
  if (answer.type === 'answer') {
    return {
      type: 'failed',
      error: 'aborted',
      detail: 'the host aborted the request',
      usage: answer.usage,
    };
  }

  return { ...answer, error: 'aborted' };
}

const decoder = new TextDecoder();

async function* readHostFrames(input: AsyncIterable<Uint8Array>): AsyncGenerator<LoopHostFrame> {
  const decode = makeFrameDecoder(hostFrameLimitBytes);

  for await (const chunk of input) {
    for (const message of decode(chunk)) {
      yield loopHostFrameSchema.parse(JSON.parse(decoder.decode(message)));
    }
  }
}

// An answer that failed to write stays in the set, so the wait at the end rejects with it.
async function removeWhenWritten(
  answering: Set<Promise<void>>,
  answered: Promise<void>,
): Promise<void> {
  try {
    await answered;
  } catch {
    return;
  }

  answering.delete(answered);
}
