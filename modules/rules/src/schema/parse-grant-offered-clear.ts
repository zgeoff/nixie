import type { JsonObject } from '@heynixie/kernel';
import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { GRANT_OFFERED_KIND, restoredGrantSchema } from '../grant/constants.ts';
import { causeSchema } from './constants.ts';

const storedOffer = z.object({
  subjectType: z.string(),
  subjectID: z.string(),
  cause: causeSchema,
  restored: restoredGrantSchema.optional(),
});

// The one reader of which subject a card is due for, and of what led to it.
export function parseGrantOfferedClear(clear: JsonObject): z.output<typeof storedOffer> {
  return parseStored(GRANT_OFFERED_KIND, storedOffer, clear);
}
