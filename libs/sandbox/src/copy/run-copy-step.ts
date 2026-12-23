import type { ExecSpec, Guest } from '../types.ts';

interface StepOutput {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly isCut: boolean;
}

interface StepInput {
  readonly stdin?: Uint8Array;
  readonly signal: AbortSignal | undefined;
}

// Runs one command of a folder copy from the guest's root, and throws when it fails.
export async function runCopyStep(
  guest: Pick<Guest, 'exec'>,
  argv: ExecSpec['argv'],
  input: StepInput,
): Promise<StepOutput> {
  input.signal?.throwIfAborted();

  const result = await guest.exec(
    { argv, cwd: '/', ...(input.stdin === undefined ? {} : { stdin: input.stdin }) },
    input.signal,
  );

  if (result.code !== 0) {
    const stderr = new TextDecoder().decode(result.stderr.bytes);

    throw new Error(
      `a step of the folder copy failed with ${result.signal ?? String(result.code)}: ${stderr}`,
    );
  }

  return { bytes: result.stdout.bytes, isCut: result.stdout.isCut };
}
