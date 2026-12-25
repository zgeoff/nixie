import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { COPY_KINDS } from './constants.ts';

const clear = z.object({ threadID: z.string(), bytes: z.int() });

// The one reader of what the record of a kept copy holds in the clear.
export function parseCopyKeptClear(stored: unknown): z.infer<typeof clear> {
  return parseStored(COPY_KINDS.kept, clear, stored);
}
