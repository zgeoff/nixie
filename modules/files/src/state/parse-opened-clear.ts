import { parseStored } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { FILE_KINDS } from '../constants.ts';

const storedClear = z.object({ threadID: z.string() });

type OpenedClear = z.output<typeof storedClear>;

// The one reader of the event that opens a saved file to one more thread.
export function parseOpenedClear(clear: JsonObject): OpenedClear {
  return parseStored(FILE_KINDS.opened, storedClear, clear);
}
