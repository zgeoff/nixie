import { z } from 'zod';
import type { Receipt } from '../types.ts';
import { parseFile } from './parse-file.ts';

const receiptSchema: z.ZodType<Receipt> = z.discriminatedUnion('outcome', [
  z.strictObject({
    format: z.literal(1),
    set: z.int().positive(),
    outcome: z.literal('published'),
    publish: z.int().positive(),
  }),
  z.strictObject({
    format: z.literal(1),
    set: z.int().positive(),
    outcome: z.literal('failed'),
    failure: z.string(),
  }),
]);

// What the job says of a set it took, or null for a receipt in no shape that nixie knows.
export function parseReceipt(text: string): Receipt | null {
  return parseFile(text, receiptSchema);
}
