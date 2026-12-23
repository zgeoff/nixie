import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';

// Older runs name the thread that opens their files, and list no files. A run that holds neither is
// refused, because reading it as one with no files would leave them out of a forget unseen. The scope
// of a run that lists its files doesn't matter.
const storedRun = z
  .object({ files: z.array(z.string()).optional(), scope: z.unknown().optional() })
  .refine((stored) => stored.files !== undefined || typeof stored.scope === 'string', {
    path: ['files'],
  });

interface RunClear {
  // The files the run wrote.
  readonly files: readonly string[];
}

// The one reader of what a code run keeps in the clear, whether it ran here or was imported. It takes
// every shape a kept store holds and gives today's.
export function parseRunClear(kind: string, clear: unknown): RunClear {
  return { files: parseStored(kind, storedRun, clear).files ?? [] };
}
