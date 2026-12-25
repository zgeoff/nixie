import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { SURFACED_KIND } from '../constants.ts';

const surfacedClear = z.object({
  // named: recalled by its ID, which says nothing about whether the fact comes up by itself.
  reason: z.enum(['search', 'trigger', 'related', 'named']),

  // The version that last changed the words that were shown.
  version: z.int(),

  // The thread that holds the words now, or null when a script read them.
  threadID: z.string().nullable(),

  // How well the fact matched by words, or null when no search by words brought it.
  score: z.number().nullable(),
});

export type SurfacedClear = z.infer<typeof surfacedClear>;

export function parseSurfacedClear(clear: unknown): SurfacedClear {
  return parseStored(SURFACED_KIND, surfacedClear, clear);
}
