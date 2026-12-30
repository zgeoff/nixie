import { SYSTEM_FLAG, versioned } from '@heynixie/versions';
import type { Versioned } from '@heynixie/versions';
import { z } from 'zod';
import type { MomentTables } from '../types.ts';

const note = z.object({ text: z.string(), atMs: z.int() });

const reflection = z.object({
  reflectionID: z.string(),
  provider: z.string(),
  model: z.string(),
  text: z.string(),
  atMs: z.int(),
});

export const momentBodySchema = z.object({
  title: z.string(),
  isTitleYours: z.boolean(),
  note: note.nullable(),
  reflections: z.array(reflection),
  threadID: z.string(),
  firstSeq: z.int(),
  lastSeq: z.int(),

  // The messages and tool uses in the stretch, as it stood when its edges were set.
  recordCount: z.int(),
});

export type MomentBody = z.infer<typeof momentBodySchema>;

export type Reflection = MomentBody['reflections'][number];

export type KeptMoment = Versioned<MomentBody>;

// Each call builds its own type, so every host installs a fresh one.
export function buildMomentItems() {
  return versioned<MomentTables>()({
    owner: 'moments',
    type: 'moment',
    body: momentBodySchema,
    undo: false,
    flags: [SYSTEM_FLAG],
  });
}

export type MomentItems = ReturnType<typeof buildMomentItems>;
