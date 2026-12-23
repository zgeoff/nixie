import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';

// A run that lists no files is refused, because reading it as one with no files would leave them out of
// a forget unseen.
const storedRun = z.object({ files: z.array(z.string()) });

interface RunClear {
  // The files the run wrote.
  readonly files: readonly string[];
}

// The one reader of what a code run keeps in the clear, whether it ran here or was imported.
export function parseRunClear(kind: string, clear: unknown): RunClear {
  return parseStored(kind, storedRun, clear);
}
