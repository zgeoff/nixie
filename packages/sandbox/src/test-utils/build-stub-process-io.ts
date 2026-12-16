import type { ProcessIO } from '../exec/start-exec-stream.ts';
import type { ExecExit } from '../types.ts';

interface StubProcessOutput {
  readonly stdout: readonly Uint8Array[];
  readonly stderr: readonly Uint8Array[];
}

interface StubProcessIO {
  readonly io: ProcessIO;

  readonly written: readonly Uint8Array[];

  readonly signals: readonly string[];

  readonly end: (exit: ExecExit) => void;
}

// A process that has already written its output, for the stream code that reads it.
export function buildStubProcessIO(output: StubProcessOutput): StubProcessIO {
  const written: Uint8Array[] = [];
  const signals: string[] = [];
  const exit = Promise.withResolvers<ExecExit>();

  return {
    io: {
      stdout: buildStream(output.stdout),
      stderr: buildStream(output.stderr),
      write: (bytes) => {
        written.push(bytes);

        return Promise.resolve();
      },
      closeStdin: () => Promise.resolve(),
      exit: exit.promise,
      stop: () => {
        if (signals.length > 0) {
          return;
        }

        signals.push('SIGTERM');
        exit.resolve({ code: null, signal: 'SIGTERM' });
      },
    },
    written,
    signals,
    end: exit.resolve,
  };
}

function buildStream(chunks: readonly Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start: (controller) => {
      for (const chunk of chunks) {
        controller.enqueue(chunk);
      }

      controller.close();
    },
  });
}
