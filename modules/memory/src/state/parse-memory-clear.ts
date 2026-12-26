import { parseStored } from '@heynixie/kernel';
import { parseVersionsClear } from '@heynixie/versions';
import { z } from 'zod';
import { EDITED_KIND, MEMORY_CLEAR_KEY, MEMORY_SUBJECTS, WRITTEN_KIND } from '../constants.ts';
import type { MemorySubject, Provenance, VersionWriter } from '../types.ts';

const storedMaker = {
  byOwner: z.boolean().optional(),
  threadID: z.string().nullable().optional(),
  moveID: z.string().optional(),
  lapse: z.literal(true).optional(),
};

const storedWriter = z.object({
  byOwner: z.boolean(),
  threadID: z.string().nullable(),
  model: z.string().nullable(),
});

const storedMemory = z.object({
  subject: z.enum(MEMORY_SUBJECTS),
  provenance: z.enum(['owner', 'untrusted']),
  untilMs: z.int().nullable(),
  wordsVersion: z.int(),
  editedVersion: z.int().optional(),
  isApproved: z.literal(true).optional(),
  writer: storedWriter,
  ...storedMaker,
});

const storedVersion = z.object({ [MEMORY_CLEAR_KEY]: storedMemory });

// An import writes a pin and a retirement with no memory fields.
const storedStateChange = z.object({ [MEMORY_CLEAR_KEY]: z.object(storedMaker).optional() });

// Who made a change here, or null for an imported change.
interface ChangeMaker {
  readonly madeBy: 'owner' | 'assistant' | 'end-time';
  readonly threadID: string | null;
  readonly moveID: string | null;
}

export type ParsedClear =
  | {
      readonly kind: 'version';
      readonly version: number;
      readonly subject: MemorySubject;
      readonly provenance: Provenance;
      readonly untilMs: number | null;
      readonly wordsVersion: number;
      readonly editedVersion: number;
      readonly isApproved: boolean;
      readonly writer: VersionWriter;
      readonly maker: ChangeMaker | null;
    }
  | { readonly kind: 'state-change'; readonly maker: ChangeMaker | null };

export function parseMemoryClear(eventKind: string, clear: unknown): ParsedClear {
  if (eventKind !== WRITTEN_KIND && eventKind !== EDITED_KIND) {
    const stored = parseStored(eventKind, storedStateChange, clear);

    return { kind: 'state-change', maker: pickMaker(stored[MEMORY_CLEAR_KEY] ?? {}) };
  }

  const stored = parseStored(eventKind, storedVersion, clear);
  const memory = stored[MEMORY_CLEAR_KEY];

  return {
    kind: 'version',
    version: parseVersionsClear(eventKind, clear).version,
    subject: memory.subject,
    provenance: memory.provenance,
    untilMs: memory.untilMs,
    wordsVersion: memory.wordsVersion,
    editedVersion: memory.editedVersion ?? memory.wordsVersion,
    isApproved: memory.isApproved === true,
    writer: memory.writer,
    maker: pickMaker(memory),
  };
}

type StoredMaker = z.infer<z.ZodObject<typeof storedMaker>>;

function pickMaker(stored: StoredMaker): ChangeMaker | null {
  if (stored.lapse === true) {
    return { madeBy: 'end-time', threadID: null, moveID: null };
  }

  return stored.byOwner === undefined
    ? null
    : {
        madeBy: stored.byOwner ? 'owner' : 'assistant',
        threadID: stored.threadID ?? null,
        moveID: stored.moveID ?? null,
      };
}
