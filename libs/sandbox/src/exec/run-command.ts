import { EXEC_OUTPUT_LIMIT_BYTES } from '../constants.ts';
import type { ExecResult } from '../types.ts';
import { readStreamOutput } from './read-stream-output.ts';
import type { ProcessIO } from './start-exec-stream.ts';

export async function runCommand(
  io: ProcessIO,
  stdin: Uint8Array | undefined,
  signal: AbortSignal | undefined,
): Promise<ExecResult> {
  const startedAt = performance.now();

  const stopOnAbort = (): void => {
    io.stop();
  };

  if (signal?.aborted === true) {
    io.stop();
  }

  signal?.addEventListener('abort', stopOnAbort, { once: true });

  try {
    const [stdout, stderr, exit] = await Promise.all([
      readStreamOutput(io.stdout, EXEC_OUTPUT_LIMIT_BYTES),
      readStreamOutput(io.stderr, EXEC_OUTPUT_LIMIT_BYTES),
      io.exit,
      writeStdin(io, stdin),
    ]);

    return { ...exit, stdout, stderr, durationMs: performance.now() - startedAt };
  } finally {
    signal?.removeEventListener('abort', stopOnAbort);
  }
}

// A process that ends before it reads its stdin breaks the pipe, and its exit says why.
async function writeStdin(io: ProcessIO, stdin: Uint8Array | undefined): Promise<void> {
  try {
    if (stdin !== undefined && stdin.byteLength > 0) {
      await io.write(stdin);
    }

    await io.closeStdin();
  } catch {}
}
