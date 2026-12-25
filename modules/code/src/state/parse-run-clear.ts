import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';

// A run that lists no files is refused, because reading it as one with no files would leave them out of
// a forget unseen.
const storedRun = z.object({
  files: z.array(z.string()),
  streams: z.array(z.string()),
  hadFiles: z.boolean(),
});

interface RunClear {
  // The files the run wrote, and its kept streams.
  readonly files: readonly string[];

  // Those of the files that are kept streams.
  readonly streams: readonly string[];

  // Whether the program was given a file, which its own files can hold a part of.
  readonly hadFiles: boolean;
}

// The one reader of what a code run keeps in the clear, whether it ran here or was imported.
export function parseRunClear(kind: string, clear: unknown): RunClear {
  return parseStored(kind, storedRun, clear);
}
