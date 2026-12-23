import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { EDITED_KIND, MEMORY_CLEAR_KEY, MEMORY_SUBJECTS, WRITTEN_KIND } from '../constants.ts';
import type { MemorySubject, Provenance } from '../types.ts';

const storedByOwner = z.boolean().optional();

const storedVersion = z.object({
  versions: z.object({ version: z.int().positive() }),
  [MEMORY_CLEAR_KEY]: z.object({
    subject: z.enum(MEMORY_SUBJECTS),
    provenance: z.enum(['owner', 'untrusted']),
    untilMs: z.int().nullable().optional(),
    byOwner: storedByOwner,
  }),
});

// An import writes a pin and a retirement with no memory fields.
const storedStateChange = z.object({
  [MEMORY_CLEAR_KEY]: z.object({ byOwner: storedByOwner }).optional(),
});

// byOwner is null for a change that no actor chose here, such as a lapse or an imported change.
export type ParsedClear =
  | {
      readonly kind: 'version';
      readonly version: number;
      readonly subject: MemorySubject;
      readonly provenance: Provenance;
      readonly untilMs: number | null;
      readonly byOwner: boolean | null;
    }
  | { readonly kind: 'state-change'; readonly byOwner: boolean | null };

// The one reader of the clear fields of each memory event. It throws UnreadableEventError for a
// version that doesn't say whose fact it is or who wrote it.
export function parseMemoryClear(eventKind: string, clear: unknown): ParsedClear {
  if (eventKind !== WRITTEN_KIND && eventKind !== EDITED_KIND) {
    const stored = parseStored(eventKind, storedStateChange, clear);

    return { kind: 'state-change', byOwner: stored[MEMORY_CLEAR_KEY]?.byOwner ?? null };
  }

  const stored = parseStored(eventKind, storedVersion, clear);
  const memory = stored[MEMORY_CLEAR_KEY];

  return {
    kind: 'version',
    version: stored.versions.version,
    subject: memory.subject,
    provenance: memory.provenance,
    untilMs: memory.untilMs ?? null,
    byOwner: memory.byOwner ?? null,
  };
}
