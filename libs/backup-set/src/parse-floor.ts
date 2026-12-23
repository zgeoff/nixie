import { z } from 'zod';
import { parseFile } from './parse-file.ts';

const floorSchema = z.strictObject({ format: z.literal(1), set: z.int().nonnegative() });

// The number at or below which the job publishes no set, or null for a floor it can't read, with which
// it publishes nothing.
export function parseFloor(text: string): number | null {
  return parseFile(text, floorSchema)?.set ?? null;
}
