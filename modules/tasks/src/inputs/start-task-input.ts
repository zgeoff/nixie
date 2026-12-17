import { z } from 'zod';
import { briefField } from './brief-field.ts';
import { limitsField } from './limits-field.ts';
import { nameField } from './name-field.ts';
import { toolsField } from './tools-field.ts';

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
});

export type StartTaskInput = z.infer<typeof startTaskInput>;
