import { parseStored } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { FILE_KINDS } from '../constants.ts';

const storedClear = z.object({ atMs: z.int() });

type StagedClear = z.output<typeof storedClear>;

// The one reader of the event that notes a file before its bytes are put.
export function parseStagedClear(clear: JsonObject): StagedClear {
  return parseStored(FILE_KINDS.staged, storedClear, clear);
}
