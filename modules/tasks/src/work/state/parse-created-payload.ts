import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { TASK_KINDS } from '../constants.ts';

const storedCreated = z.object({ name: z.string(), brief: z.string() });

// The one reader of a task's name and brief, in every shape a kept store holds.
export function parseCreatedPayload(payload: unknown): z.infer<typeof storedCreated> {
  return parseStored(TASK_KINDS.created, storedCreated, payload);
}
