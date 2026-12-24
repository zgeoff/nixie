import type { JsonObject } from '@heynixie/kernel';
import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { SUGGESTION_ENDED_KIND } from '../suggest/constants.ts';

const storedEnd = z.object({
  ended: z.enum(['approved', 'rejected', 'expired', 'withdrawn']),
  endedAtMs: z.int(),
});

type SuggestionEndedClear = z.output<typeof storedEnd>;

// The one reader of how a suggestion ended, and when.
export function parseSuggestionEndedClear(clear: JsonObject): SuggestionEndedClear {
  return parseStored(SUGGESTION_ENDED_KIND, storedEnd, clear);
}
