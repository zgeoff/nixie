import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { TASK_KINDS } from '../constants.ts';

const storedEnding = z.object({ reason: z.string() });

// The one reader of why a task ended itself, in every shape a kept store holds.
export function parseEndingPayload(payload: unknown): z.infer<typeof storedEnding> {
  return parseStored(TASK_KINDS.ending, storedEnding, payload);
}
