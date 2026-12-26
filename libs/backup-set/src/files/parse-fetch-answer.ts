import { z } from 'zod';
import type { FetchAnswer } from '../types.ts';
import { parseFile } from './parse-file.ts';

const fileNames = z.array(z.string());

const answerSchema: z.ZodType<FetchAnswer> = z.discriminatedUnion('outcome', [
  z.strictObject({
    format: z.literal(1),
    askedAtMs: z.int(),
    outcome: z.literal('fetched'),
    fileNames,
  }),
  z.strictObject({
    format: z.literal(1),
    askedAtMs: z.int(),
    outcome: z.literal('failed'),
    failure: z.string(),
  }),
]);

// How the job's fetch of the newest pair went, or null for an answer in no shape that nixie knows.
export function parseFetchAnswer(text: string): FetchAnswer | null {
  return parseFile(text, answerSchema);
}
