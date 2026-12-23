import type { JsonObject } from '@heynixie/kernel';
import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { RULE_LAPSED_KIND } from '../constants.ts';

const storedLapse = z.object({ version: z.int().positive() });

export type LapseClear = z.output<typeof storedLapse>;

// The one reader of the version that an ask or deny rule lapsed at.
export function parseLapseClear(clear: JsonObject): LapseClear {
  return parseStored(RULE_LAPSED_KIND, storedLapse, clear);
}
