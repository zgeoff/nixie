import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { readChoices } from '../choices/read-choices.ts';
import { READS_MODELS } from '../constants.ts';
import type { ModelsDeps, ModelsScope } from '../types.ts';

const listForTasksInput = z.strictObject({});

const taskModelOutput = z.object({
  name: z.string(),
  about: z.string().describe('When to pick it.'),
  asksFirst: z.boolean(),
});

const listForTasksOutput = z.object({ models: z.array(taskModelOutput) });

// The names that whoever starts a task can pick from. It says nothing of the provider behind one.
export function buildListForTasks<Profile>(
  deps: ModelsDeps<Profile>,
): Operation<ModelsScope, z.infer<typeof listForTasksInput>, z.infer<typeof listForTasksOutput>> {
  return {
    description:
      "Lists the models that {{ owner.name }} set up for tasks, and returns each one's name, what it is for and whether a task on it asks {{ owner.name }} first. Use it before you start a task that needs another model than the usual one. The list is empty when every task runs on the usual one.",
    input: listForTasksInput,
    output: listForTasksOutput,
    impact: () => READS_MODELS,
    describe: () => ({ sentence: 'List the models for tasks', fields: [] }),
    sources: () => [],
    apply: async (tx) => {
      const read = await readChoices(tx, deps);

      return done({
        models: Object.entries(read.choices.taskModels).map(([name, model]) => ({
          name,
          about: model.about,
          asksFirst: model.asksFirst,
        })),
      });
    },
  };
}
