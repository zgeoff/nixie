import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { TASK_KINDS } from '../constants.ts';

const storedKept = z.object({ text: z.string(), zone: z.string().exactOptional() });

export type KeptWords = z.infer<typeof storedKept>;

// The one reader of a message that waits for a task's next start.
export function parseKeptPayload(payload: unknown): KeptWords {
  return parseStored(TASK_KINDS.messageKept, storedKept, payload);
}
