import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { MEMORY_CLEAR_KEY, MEMORY_SUBJECTS } from '../constants.ts';
import type { MemoryClear } from '../types.ts';

const memoryClearSchema = z.object({
  subject: z.enum(MEMORY_SUBJECTS).optional(),
  provenance: z.enum(['owner', 'untrusted']).optional(),
  untilMs: z.int().nullable().optional(),
  byOwner: z.boolean().optional(),
  lapse: z.literal(true).optional(),
});

const versionsClearSchema = z.object({ version: z.int().positive() });

export interface ParsedClear {
  readonly memory: MemoryClear;
  readonly version: number;
}

// The envelope's clear fields, memory's own and the version the versions helpers recorded. An
// envelope that fails here was not written by memory's operations, which only a bug can cause.
export function parseMemoryClear(clear: JsonObject | null, eventID: string): ParsedClear {
  const memory = memoryClearSchema.safeParse(clear?.[MEMORY_CLEAR_KEY] ?? {});
  const versions = versionsClearSchema.safeParse(clear?.['versions']);

  if (!memory.success || !versions.success) {
    throw new Error(`memory event ${eventID} lacks its clear fields`);
  }

  return { memory: memory.data, version: versions.data.version };
}
