import type { JsonObject } from '@heynixie/kernel';
import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { SUGGESTION_MADE_KIND } from '../suggest/constants.ts';

const storedMade = z.object({ answerIDs: z.array(z.string()) });

type SuggestionMadeClear = z.output<typeof storedMade>;

// The one reader of which kept answers a suggestion counts.
export function parseSuggestionMadeClear(clear: JsonObject): SuggestionMadeClear {
  return parseStored(SUGGESTION_MADE_KIND, storedMade, clear);
}
