import type { JsonObject } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { VERSIONS_CLEAR_KEY } from '../constants.ts';

const versionsClearSchema = z.object({
  change: z.enum(['write', 'edit', 'retire', 'restore', 'flag']),
  version: z.int().positive(),
  flag: z.string().optional(),
  on: z.boolean().optional(),
  flags: z.array(z.string()).optional(),
  undoes: z.string().optional(),
});

export type VersionsClear = z.infer<typeof versionsClearSchema>;

// The projection builds rows from the envelope's clear fields alone, so a rebuild over erased
// payloads gives the same rows as the live path.
export function parseVersionsClear(clear: JsonObject | null, eventID: string): VersionsClear {
  const parsed = versionsClearSchema.safeParse(clear?.[VERSIONS_CLEAR_KEY]);

  invariant(parsed.success, () => `versions event ${eventID} lacks its clear fields`);

  return parsed.data;
}
