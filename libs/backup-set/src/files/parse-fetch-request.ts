import { z } from 'zod';
import { parseFile } from './parse-file.ts';

const requestSchema = z.strictObject({ format: z.literal(1), askedAtMs: z.int() });

// When nixie asked for the newest pair, or null for a request in no shape that this release knows.
export function parseFetchRequest(text: string): number | null {
  return parseFile(text, requestSchema)?.askedAtMs ?? null;
}
