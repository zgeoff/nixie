import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { unknownToolsRefusal } from '../../operations/refuse-unknown-tools.ts';

export const nameTakenRefusal = z.object({
  kind: z.literal('name-taken'),
  taskID: field.id('tasks.task'),
  sentence: z.string(),
});

export const alreadyOpenRefusal = z.object({
  kind: z.literal('already-open'),
  taskID: field.id('tasks.task'),
  sentence: z.string(),
});

export const overLimitRefusal = z.object({
  kind: z.literal('over-limit'),
  limit: z.enum(['turns', 'dollars']),
  max: z.number(),
});

export const createRefusal = z.discriminatedUnion('kind', [
  unknownToolsRefusal,
  nameTakenRefusal,
  alreadyOpenRefusal,
  overLimitRefusal,

  // What the task would wait for stopped fitting while a card waited.
  z.object({ kind: z.literal('wait-refused'), sentence: z.string() }),
]);
