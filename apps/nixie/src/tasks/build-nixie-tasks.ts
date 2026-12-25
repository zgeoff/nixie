import type { createModels } from '@heynixie/models';
import { createTasks } from '@heynixie/tasks';
import type { CreateTasksOptions } from '@heynixie/tasks';

// The models feature's ports, read inside the caller's transaction.
type NixieTaskModels = Pick<ReturnType<typeof createModels<never>>, 'findPrice' | 'hasPrices'>;

// The kinds of place that each sending tool goes to. A task that starts later has to name one of them for
// each such tool that it gets, so the user's yes covers the sends too.
const SENDS_TO: ReadonlyMap<string, readonly string[]> = new Map([
  ['mail.send', ['address']],
  ['mail.reply', ['address']],
  ['google.mail-send', ['address']],
  ['google.mail-reply', ['address']],
  ['google.mail-send-draft', ['address']],
  ['google.calendar-respond', ['address']],
  ['texts.send', ['phone-number']],
]);

export interface NixieTasksOptions extends Omit<
  CreateTasksOptions,
  'findPrice' | 'hasPrices' | 'listModels' | 'readPlaceKinds'
> {
  readonly models: NixieTaskModels;
}

// The tasks feature as the standard distribution wires it, on the model chosen for tasks or the one a
// task asks for by name.
export function buildNixieTasks(options: NixieTasksOptions) {
  const { models, ...wiring } = options;

  return createTasks({
    ...wiring,

    readPlaceKinds: (_wired, operation) => Promise.resolve(SENDS_TO.get(operation) ?? null),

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
