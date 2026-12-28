import { z } from 'zod';
import { SET_FILES } from '../constants.ts';
import type { Manifest } from '../types.ts';
import { parseFile } from './parse-file.ts';

const wholeNumber = z.int().nonnegative();
const lineSchema = z.strictObject({ lineID: z.string(), fromSeq: wholeNumber });

const copySchema = z.strictObject({
  name: z.enum([SET_FILES.data, SET_FILES.keys]),
  bytes: wholeNumber,
  sha256: z.hex().length(64),
});

const manifestSchema: z.ZodType<Manifest> = z.strictObject({
  format: z.literal(1),
  stagedFiles: z.array(z.string()).exactOptional(),
  set: z.int().positive(),
  why: z.enum(['schedule', 'forget', 'asked']),
  stagedAtMs: z.int(),
  hasFilesFolder: z.boolean(),
  lacksFiles: z.boolean(),
  copyID: z.string(),
  logSeq: wholeNumber,
  lines: z.array(lineSchema),
  copies: z
    .array(copySchema)
    .length(2)
    .refine((copies) => copies[0]?.name !== copies[1]?.name),
});

// What a set holds, or null for a manifest in no shape that this release knows.
export function parseManifest(text: string): Manifest | null {
  return parseFile(text, manifestSchema);
}
