import { parseStored } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { FILE_KINDS } from '../constants.ts';

export interface SavedClear {
  readonly feature: string;
  readonly mediaType: string;
  readonly ruleType: string;
  readonly bytes: number;
  readonly threadIDs: readonly string[];
  readonly isShared: boolean;
  readonly isListed: boolean;
}

const storedClear = z.object({
  feature: z.string(),
  mediaType: z.string(),
  ruleType: z.string(),
  bytes: z.int(),
  threadIDs: z.array(z.string()),

  // Each is absent unless the save set it, as in every older event.
  isShared: z.boolean().optional(),
  isListed: z.boolean().optional(),
});

// The one reader of the clear part of a saved file's event.
export function parseSavedClear(clear: JsonObject): SavedClear {
  const stored = parseStored(FILE_KINDS.saved, storedClear, clear);

  return { ...stored, isShared: stored.isShared ?? false, isListed: stored.isListed ?? true };
}
