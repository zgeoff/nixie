import type { JsonObject } from '@heynixie/kernel';
import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { TASK_OFFERED_KIND } from '../grant/constants.ts';

const storedOffer = z.object({ taskType: z.string(), taskID: z.string() });

// The one reader of which task a card is due for.
export function parseTaskOfferedClear(clear: JsonObject): z.output<typeof storedOffer> {
  return parseStored(TASK_OFFERED_KIND, storedOffer, clear);
}
