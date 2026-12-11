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

interface WriteFailure {
  readonly kind: 'write_failed';
  readonly error: unknown;
}

// Serves several requests at once. A frame that fails its schema, or a frame that fails to write,
// rejects at once and aborts every open request, and the caller exits, because the host turns a
// closed channel into a failed request, and a guest that can't write can answer nothing.
export async function runLoopGuest(io: LoopGuestIO): Promise<void> {
  const open = new Map<number, AbortController>();
  const answering = new Set<Promise<void>>();

  const writeFailure = Promise.withResolvers<WriteFailure>();
  const writeFrame = makeFrameWriter(io.write);

  const answerAndWrite = async (frame: RequestFrame, signal: AbortSignal): Promise<void> => {
    const answer = await answerRequest(frame, io.pickAdapter, signal);

    open.delete(frame.request);

    try {
      await writeFrame({ request: frame.request, ...answer });
    } catch (error) {
      writeFailure.resolve({ kind: 'write_failed', error });
    }
  };

  const frames = readHostFrames(io.input);

  try {
    while (true) {
      const next = await Promise.race([frames.next(), writeFailure.promise]);

      if ('kind' in next) {
        throw next.error;
      }

      if (next.done === true) {
        break;
      }

      const frame = next.value;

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
      void removeWhenAnswered(answering, answered);
    }

    const settled = await Promise.race([Promise.all(answering), writeFailure.promise]);

    if (!Array.isArray(settled)) {
      throw settled.error;
    }
  } catch (error) {
    for (const abort of open.values()) {
      abort.abort();
    }

    // The read may wait on stdin for ever, so the run stops reading without waiting for it.
    void closeFrames(frames);
    throw error;
  }
}

const encoder = new TextEncoder();

// 2 answers can end at once, so each frame waits for the one before it, and no 2 frames interleave.
// After one write rejects, every later frame rejects with the same error and writes nothing.
function makeFrameWriter(
  write: (bytes: Uint8Array) => Promise<void>,
): (frame: LoopGuestFrame) => Promise<void> {
  let previous: Promise<void> = Promise.resolve();
  let failure: { readonly error: unknown } | null = null;

  return async (frame) => {
    const before = previous;
    const done = Promise.withResolvers<void>();

    previous = done.promise;

    await before;

    try {
      if (failure !== null) {
        throw failure.error;
      }

      const bytes = encodeFrame(encoder.encode(JSON.stringify(frame)));

      await write(bytes);
    } catch (error) {
      failure ??= { error };
      throw error;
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

async function* readHostFrames(
  input: AsyncIterable<Uint8Array>,
): AsyncGenerator<LoopHostFrame, void> {
  const decode = makeFrameDecoder(hostFrameLimitBytes);

  for await (const chunk of input) {
    for (const message of decode(chunk)) {
      yield loopHostFrameSchema.parse(JSON.parse(decoder.decode(message)));
    }
  }
}

// An answer never rejects: a failed write resolves the run's write failure instead.
async function removeWhenAnswered(
  answering: Set<Promise<void>>,
  answered: Promise<void>,
): Promise<void> {
  await answered;

  answering.delete(answered);
}

async function closeFrames(frames: AsyncGenerator<LoopHostFrame, void>): Promise<void> {
  try {
    await frames.return();
  } catch {
    // the input failed as it closed, and the run has already rejected
  }
}
