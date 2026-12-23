import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { VERSIONS_CLEAR_KEY } from '../constants.ts';

const flagList = z.array(z.string());
const everyChange = { version: z.int().positive(), undoes: z.string().optional() };

const versionsFieldsSchema = z.discriminatedUnion('change', [
  z.object({ ...everyChange, change: z.literal('write'), flags: flagList.optional() }),
  z.object({ ...everyChange, change: z.enum(['edit', 'retire', 'restore']) }),
  z.object({ ...everyChange, change: z.literal('flag'), flag: z.string(), on: z.boolean() }),
]);

const versionsClearSchema = z.object({ [VERSIONS_CLEAR_KEY]: versionsFieldsSchema });

export type VersionsClear = z.infer<typeof versionsFieldsSchema>;

// The projection builds rows from the envelope's clear fields alone, so a rebuild over erased
// payloads gives the same rows as the live path.
export function parseVersionsClear(eventKind: string, clear: unknown): VersionsClear {
  return parseStored(eventKind, versionsClearSchema, clear)[VERSIONS_CLEAR_KEY];
}
