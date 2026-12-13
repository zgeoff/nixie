import { collectImageProfiles } from '@heynixie/connectors/image';
import type { ImagesConfig } from '@heynixie/connectors/image';
import type { TaskStartBounds } from '@heynixie/tasks/task';
import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';

const taskModelSchema = z.strictObject({ name: z.string(), description: z.string() });

const imageModelSchema = z.strictObject({
  profile: z.string(),
  model: z.string(),
  isDefault: z.boolean(),
});

const modelsSchema = z.union([z.array(taskModelSchema), z.array(imageModelSchema)]);

export function buildModelListTool(
  tasks: TaskStartBounds['models'],
  images: ImagesConfig | null,
): ToolDefinition {
  const taskModels = tasks.map((entry) => ({ name: entry.name, description: entry.description }));

  const imageModels =
    images === null
      ? []
      : collectImageProfiles(images).map((entry) => ({
          profile: entry.profile,
          model: entry.model,
          isDefault: entry.profile === images.default,
        }));

  return defineTool({
    name: 'model.list',
    description:
      'Lists task model names and descriptions or image profiles with their models and default. ' +
      'Use it to choose a model before starting or scheduling work or drawing a picture. ' +
      'Leave the choice out of those calls to use the default.',
    input: z.strictObject({
      for: z
        .enum(['task', 'image'])
        .describe('task for task.start or task.define, image for image.draw.'),
    }),
    output: z.strictObject({ models: modelsSchema }),
    declaration: {
      effects: ['read'],
      destinations: [],
      amount: null,
      content: [],
      results: { models: 'owner_data' },
    },
    execution: 'direct',
    run: (call, context) => {
      const tools = context.run.tools;

      const choices = {
        task: tools.includes('task.start') || tools.includes('task.define') ? taskModels : [],
        image: tools.includes('image.draw') ? imageModels : [],
      };

      return Promise.resolve({ status: 'ok', result: { models: choices[call.input.for] } });
    },
  });
}
