import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { CODE_KINDS } from '../constants.ts';

const storedRun = z.object({ files: z.array(z.string()), streams: z.array(z.string()) });

interface RunClear {
  // The files the run wrote, and its kept streams.
  readonly files: readonly string[];

  // Those of the files that are kept streams.
  readonly streams: readonly string[];
}

export function parseRunClear(clear: unknown): RunClear {
  return parseStored(CODE_KINDS.ran, storedRun, clear);
}
