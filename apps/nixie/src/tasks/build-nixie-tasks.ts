import type { createModels } from '@heynixie/models';
import { createTasks } from '@heynixie/tasks';
import type { CreateTasksOptions } from '@heynixie/tasks';

// The models feature's ports, read inside the caller's transaction.
type NixieTaskModels = Pick<ReturnType<typeof createModels<never>>, 'findPrice' | 'listTaskModels'>;

export interface NixieTasksOptions extends Omit<
  CreateTasksOptions,
  'findPrice' | 'listModels' | 'maxActions'
> {
  readonly models: NixieTaskModels;
}

// A few reflections that say something new are worth more than one on each moment.
const MAX_ACTIONS: Readonly<Record<string, number>> = { 'moments.reflect': 3 };

// The tasks feature as the standard distribution wires it, on the model chosen for tasks or the one a
// task asks for by name.
export function buildNixieTasks(options: NixieTasksOptions) {
  const { models, ...wiring } = options;

  return createTasks({
    ...wiring,
    maxActions: MAX_ACTIONS,
    listModels: async (wired) => {
      const listed = await models.listTaskModels(wired);

      return listed.map((model) => ({ name: model.name, about: model.about }));
    },
    findPrice: models.findPrice,
  });
}
