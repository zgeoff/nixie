import { field, parseStored } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { LINK_TYPES } from '../constants.ts';

// What a linked or an unlinked event keeps in clear.
export const linkClearSchema = z.object({
  item: z.int().nullable(),
  to: field.subject(),
  type: z.enum(LINK_TYPES),
});

export type LinkClear = z.infer<typeof linkClearSchema>;

export function parseLinkClear(eventKind: string, clear: JsonObject): LinkClear {
  return parseStored(eventKind, linkClearSchema, clear);
}

export const linkPayloadSchema = z.object({ reason: z.string().nullable() });
