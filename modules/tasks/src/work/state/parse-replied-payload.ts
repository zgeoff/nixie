import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { TASK_KINDS } from '../constants.ts';

const storedReplied = z.object({ text: z.string() });

// The one reader of what a run said last, in every shape a kept store holds.
export function parseRepliedPayload(payload: unknown): z.infer<typeof storedReplied> {
  return parseStored(TASK_KINDS.replied, storedReplied, payload);
}
