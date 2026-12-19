import { z } from 'zod';
import { briefField } from './brief-field.ts';
import { limitsField } from './limits-field.ts';
import { nameField } from './name-field.ts';
import { toolsField } from './tools-field.ts';

const modelField = z
  .object({ provider: z.string().min(1), model: z.string().min(1), effort: z.string().optional() })
  .describe('The model the task runs on. Leave it out for the usual one.');

export const startTaskInput = z.object({
  name: nameField.describe(
    'A short label for the task, up to 120 characters, such as "Compare kettles".',
  ),
  brief: briefField.describe(
    'Everything the task needs to do the work, since it sees nothing else of the conversation.',
  ),
  tools: toolsField
    .optional()
    .describe(
      'The tools the task may use, by name. Leave it out to give it every tool a task may hold. A name a task may not hold refuses the start and lists the ones it may.',
    ),
  limits: limitsField.optional(),
  model: modelField.optional(),
  memory: z
    .enum(['none', 'read'])
    .optional()
    .describe('none for a task that is told nothing nixie remembers. Leave it out for read.'),
});

export type StartTaskInput = z.infer<typeof startTaskInput>;
