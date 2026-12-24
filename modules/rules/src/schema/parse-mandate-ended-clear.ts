import type { JsonObject } from '@heynixie/kernel';
import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { MANDATE_ENDED_KIND } from '../mandate/constants.ts';

const storedEnd = z.object({ ended: z.enum(['early', 'expired']) });

type MandateEndedClear = z.output<typeof storedEnd>;

// The one reader of how a mandate ended.
export function parseMandateEndedClear(clear: JsonObject): MandateEndedClear {
  return parseStored(MANDATE_ENDED_KIND, storedEnd, clear);
}
