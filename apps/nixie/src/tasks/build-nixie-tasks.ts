import type { createModels } from '@heynixie/models';
import { createTasks } from '@heynixie/tasks';
import type { CreateTasksOptions } from '@heynixie/tasks';
import { findAskingThread } from '@heynixie/threads';

// The models feature's ports, read inside the caller's transaction.
type NixieTaskModels = Pick<ReturnType<typeof createModels<never>>, 'findPrice' | 'listTaskModels'>;

export interface NixieTasksOptions extends Omit<
  CreateTasksOptions,
  'findPrice' | 'listModels' | 'mayInspectProposals'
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

    // The main chat reads the proposals of every task, whose reports come to it. Any other caller reads
    // its own alone.
    mayInspectProposals: (_wired, caller) =>
      Promise.resolve(findAskingThread(caller.cause) === wiring.threadID),
  });
}
