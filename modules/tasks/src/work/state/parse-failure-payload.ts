import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { TASK_KINDS } from '../constants.ts';

const storedFailure = z.object({ text: z.string(), lastError: z.string().nullable() });

// The one reader of why a run failed: nixie's own words, and the provider's for the last error.
export function parseFailurePayload(payload: unknown): z.infer<typeof storedFailure> {
  return parseStored(TASK_KINDS.runEnded, storedFailure, payload);
}
