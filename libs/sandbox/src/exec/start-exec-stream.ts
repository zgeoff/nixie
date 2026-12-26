import { encodeFrame, makeFrameDecoder } from '@heynixie/wire';
import { EXEC_OUTPUT_LIMIT_BYTES } from '../constants.ts';
import type { ExecExit, ExecStream, StreamExit } from '../types.ts';
import { readStreamTail } from './read-stream-tail.ts';

export interface ProcessIO {
  readonly stdout: ReadableStream<Uint8Array>;
  readonly stderr: ReadableStream<Uint8Array>;
  readonly write: (bytes: Uint8Array) => Promise<void>;
  readonly closeStdin: () => Promise<void>;
  readonly exit: Promise<ExecExit>;

  // safe to call twice
  readonly stop: () => void;
}

export function startExecStream(io: ProcessIO, maxMessageBytes: number): ExecStream {
  const exit = waitForStreamExit(io);

  void settleQuietly(exit);

  return {
    messages: readMessages(io, maxMessageBytes),
    send: (message) => io.write(encodeFrame(message)),
    exit,
    stop: () => {
      io.stop();

      return exit;
    },
  };
}

async function waitForStreamExit(io: ProcessIO): Promise<StreamExit> {
  const [ended, stderr] = await Promise.all([
    io.exit,
    readStreamTail(io.stderr, EXEC_OUTPUT_LIMIT_BYTES),
  ]);

  return { ...ended, stderr };
}

// A caller that never reads the exit must not leave its failure unhandled.
async function settleQuietly(work: Promise<unknown>): Promise<void> {
  try {
    await work;
  } catch {}
}

async function* readMessages(
  io: ProcessIO,
  maxMessageBytes: number,
): AsyncGenerator<Uint8Array<ArrayBuffer>> {
  const decode = makeFrameDecoder(maxMessageBytes);

  for await (const chunk of io.stdout) {
    yield* decodeOrStop(io, () => decode(chunk));
  }
}

function decodeOrStop(
  io: ProcessIO,
  decode: () => readonly Uint8Array<ArrayBuffer>[],
): readonly Uint8Array<ArrayBuffer>[] {
  try {
    return decode();
  } catch (error) {
    io.stop();
    throw error;
  }
}
