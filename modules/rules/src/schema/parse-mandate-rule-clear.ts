import type { JsonObject } from '@heynixie/kernel';
import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { MANDATE_RULE_WRITTEN_KIND } from '../mandate/constants.ts';

const storedMandateRule = z.object({
  actionID: z.string(),
  version: z.int().positive(),
  expiresAtMs: z.int(),
});

export type MandateRuleClear = z.output<typeof storedMandateRule>;

// The one reader of which mandate wrote a rule, and when that mandate ends.
export function parseMandateRuleClear(clear: JsonObject): MandateRuleClear {
  return parseStored(MANDATE_RULE_WRITTEN_KIND, storedMandateRule, clear);
}
