import type { createModels } from '@heynixie/models';
import { createTasks } from '@heynixie/tasks';
import type { CreateTasksOptions } from '@heynixie/tasks';

// The models feature's ports, read inside the caller's transaction.
type NixieTaskModels = Pick<ReturnType<typeof createModels<never>>, 'findPrice' | 'hasPrices'>;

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

    // Every task runs on the usual model until the agent's model reads which one a task names, so a task
    // is refused a model that it wouldn't get.
    listModels: () => Promise.resolve([]),
    findPrice: models.findPrice,
    hasPrices: (wired, taskModel) => {
      const asked = taskModel === null ? { role: 'task' as const } : { taskModel };

      return models.hasPrices(wired, asked);
    },
  });
}
