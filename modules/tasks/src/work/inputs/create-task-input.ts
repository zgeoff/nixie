import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { briefField } from '../../inputs/brief-field.ts';
import { limitsField } from '../../inputs/limits-field.ts';
import { nameField } from '../../inputs/name-field.ts';

const contextField = z.strictObject({
  persona: z.literal(false).exactOptional(),
  memory: z.literal(false).exactOptional(),
});

export const createTaskInput = z.strictObject({
  name: nameField.describe(
    'A short label, up to 120 characters, such as "Compare kettles". No other task that has not ended may have it.',
  ),
  brief: briefField.describe(
    'Everything the task needs to do the work, since it sees nothing else of the conversation.',
  ),
  ongoing: z
    .boolean()
    .exactOptional()
    .describe(
      'true for a task that keeps what it learned from one run to the next, such as one that compares this week with the last. It stays open after its report until you stop it with tasks_stop. Leave it out for a task that starts fresh each time and ends when its work does.',
    ),
  when: field
    .trigger()
    .exactOptional()
    .describe(
      'What starts the task, each time it happens. Leave it out to start now, or to have an ongoing task wait for your first message.',
    ),
  actions: z
    .array(z.string(), { error: 'set actions to a list of tools or areas, or leave it out' })
    .exactOptional()
    .describe(
      'The only things the task may use: a tool by its name, or an area for all of its tools, such as "notebook". An outside server is an area too, so "garden" gives all its tools and "garden.dig" only that one. Leave it out to give the task everything a task may use.',
    ),
  context: contextField
    .exactOptional()
    .describe(
      'Leave it out, and the task reads your persona and the pinned memory. Set persona or memory to false to leave that out. For a cold read of a skill or a document, set both to false, so the task reads it with nothing you know.',
    ),
  limits: limitsField.exactOptional(),
});

export type CreateTaskInput = z.infer<typeof createTaskInput>;
