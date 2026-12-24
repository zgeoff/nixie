import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { MOMENTS_CLEAR_KEY } from '../constants.ts';

const stretchFacts = z.object({
  threadID: z.string(),
  firstSeq: z.int(),
  lastSeq: z.int(),
  reflectionCount: z.int(),
});

const storedVersion = z.object({ [MOMENTS_CLEAR_KEY]: stretchFacts });

export function parseMomentClear(kind: string, clear: unknown): z.infer<typeof stretchFacts> {
  return parseStored(kind, storedVersion, clear)[MOMENTS_CLEAR_KEY];
}
