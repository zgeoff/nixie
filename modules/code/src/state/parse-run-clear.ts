import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';

// The files the run wrote. A run recorded while the code feature kept its own files lists none.
const storedRun = z.object({ files: z.array(z.string()).default([]) });

// The one reader of what a code run keeps in the clear, whether it ran here or was imported. It takes
// every shape a kept store holds and gives today's.
export function parseRunClear(kind: string, clear: unknown): z.infer<typeof storedRun> {
  return parseStored(kind, storedRun, clear);
}
