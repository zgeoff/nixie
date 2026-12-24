import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { TASK_KINDS } from '../constants.ts';

const storedWords = z.object({
  name: z.string(),
  brief: z.string(),
  when: z.object({ on: z.string(), match: z.json() }).nullable(),
});

export type DefinitionWords = z.infer<typeof storedWords>;

// The one reader of a task's name, its brief and what it waits for, from the event that made or last
// changed the task.
export function parseDefinitionWords(payload: unknown): DefinitionWords {
  return parseStored(TASK_KINDS.created, storedWords, payload);
}
