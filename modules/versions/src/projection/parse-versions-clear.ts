import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { VERSIONS_CLEAR_KEY } from '../constants.ts';

const versionsFieldsSchema = z.object({
  change: z.enum(['write', 'edit', 'retire', 'restore', 'flag']),
  version: z.int().positive(),
  flag: z.string().optional(),
  on: z.boolean().optional(),
  flags: z.array(z.string()).optional(),
  undoes: z.string().optional(),
});

const versionsClearSchema = z.object({ [VERSIONS_CLEAR_KEY]: versionsFieldsSchema });

export type VersionsClear = z.infer<typeof versionsFieldsSchema>;

// The projection builds rows from the envelope's clear fields alone, so a rebuild over erased
// payloads gives the same rows as the live path.
export function parseVersionsClear(eventKind: string, clear: unknown): VersionsClear {
  return parseStored(eventKind, versionsClearSchema, clear)[VERSIONS_CLEAR_KEY];
}
