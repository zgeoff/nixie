import { versioned } from '@heynixie/versions';
import { z } from 'zod';
import { MEMORY_SUBJECTS, PINNED_FLAG } from '../constants.ts';
import type { MemoryTables } from '../types.ts';

const subjectRef = z.object({
  type: z.templateLiteral([z.string(), '.', z.string()]),
  id: z.string().min(1),
});

export const itemBodySchema = z.object({
  text: z.string(),
  gist: z.string(),
  topic: z.string(),
  triggers: z.array(z.string()),
  subject: z.enum(MEMORY_SUBJECTS),
  untilMs: z.int().nullable(),
  sources: z.array(subjectRef),

  // What was said when the fact came up. Only an imported fact has one.
  quote: z.string().exactOptional(),
});

export type StoredBody = z.infer<typeof itemBodySchema>;

// Memory items keep every version, a pin flag, and undo for the notices. Each call builds its own
// type, so every host installs a fresh one.
export function buildMemoryItems() {
  return versioned<MemoryTables>()({
    owner: 'memory',
    type: 'item',
    body: itemBodySchema,
    flags: [PINNED_FLAG],
    undo: true,
  });
}

export type MemoryItems = ReturnType<typeof buildMemoryItems>;
