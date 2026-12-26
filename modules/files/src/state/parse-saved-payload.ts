import { parseStored } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { FILE_KINDS } from '../constants.ts';

export interface SavedPayload {
  readonly name: string;
  readonly key: string;
  readonly durationMs: number | null;
}

const storedPayload = z.object({
  name: z.string(),
  key: z.base64(),
  durationMs: z.int().nullable(),
});

// The one reader of the sealed part of a saved file's event.
export function parseSavedPayload(payload: JsonObject): SavedPayload {
  return parseStored(FILE_KINDS.saved, storedPayload, payload);
}
