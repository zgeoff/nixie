import type { createModels } from '@heynixie/models';
import { createTasks } from '@heynixie/tasks';
import type { CreateTasksOptions } from '@heynixie/tasks';

// The models feature's ports, read inside the caller's transaction.
type NixieTaskModels = Pick<
  ReturnType<typeof createModels<never>>,
  'findPrice' | 'hasPrices' | 'listTaskModels'
>;

export interface NixieTasksOptions extends Omit<
  CreateTasksOptions,
  'findPrice' | 'hasPrices' | 'listModels'
> {
  readonly models: NixieTaskModels;
}

// The tasks feature as the standard distribution wires it, on the model chosen for tasks or the one a
// task asks for by name.
export function buildNixieTasks(options: NixieTasksOptions) {
  const { models, ...wiring } = options;

  return createTasks({
    ...wiring,
    listModels: async (wired) => {
      const listed = await models.listTaskModels(wired);

      return listed.map((model) => ({ name: model.name, about: model.about }));
    },
    findPrice: models.findPrice,
    hasPrices: (wired, taskModel) => models.hasPrices(wired, { taskModel }),
  });
}
