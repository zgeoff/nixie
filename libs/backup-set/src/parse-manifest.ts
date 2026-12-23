import { z } from 'zod';
import { SET_FILES } from './constants.ts';
import { parseFile } from './parse-file.ts';
import type { Manifest } from './types.ts';

const wholeNumber = z.int().nonnegative();
const lineSchema = z.strictObject({ lineID: z.string(), fromSeq: wholeNumber });

const copySchema = z.strictObject({
  name: z.enum([SET_FILES.data, SET_FILES.keys]),
  bytes: wholeNumber,
  sha256: z.string(),
});

const manifestSchema: z.ZodType<Manifest> = z.strictObject({
  format: z.literal(1),
  set: z.int().positive(),
  why: z.enum(['schedule', 'forget', 'asked']),
  stagedAtMs: z.int(),
  copyID: z.string(),
  logSeq: wholeNumber,
  lines: z.array(lineSchema),
  copies: z.array(copySchema),
});

// What a set holds, or null for a manifest in no shape that this release knows.
export function parseManifest(text: string): Manifest | null {
  return parseFile(text, manifestSchema);
}
