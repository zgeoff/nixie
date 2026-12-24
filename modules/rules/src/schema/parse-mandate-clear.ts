import type { JsonObject } from '@heynixie/kernel';
import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { MANDATE_OPENED_KIND } from '../mandate/constants.ts';

const storedMandate = z.object({
  actionID: z.string(),
  ruleIDs: z.array(z.string()),
  expiresAtMs: z.int(),
});

type MandateClear = z.output<typeof storedMandate>;

// The one reader of what a mandate opened with.
export function parseMandateClear(clear: JsonObject): MandateClear {
  return parseStored(MANDATE_OPENED_KIND, storedMandate, clear);
}
