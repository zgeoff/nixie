import type { createModels } from '@heynixie/models';
import { createTasks } from '@heynixie/tasks';
import type { CreateTasksOptions, QuestionFamily } from '@heynixie/tasks';

// The models feature's prices, read inside the caller's transaction.
type NixieTaskPrices = Pick<ReturnType<typeof createModels<never>>, 'findPrice' | 'hasPrices'>;

export interface NixieTasksOptions extends Omit<
  CreateTasksOptions,
  'family' | 'findPrice' | 'hasPrices' | 'maxActions'
> {
  readonly prices: NixieTaskPrices;
}

// The family each question lists under for the assistant. Every other operation's question is an
// action.
const QUESTION_FAMILY: Readonly<Record<string, QuestionFamily>> = {
  'skills.write': 'skill',
  'skills.edit': 'skill',
  'skills.retire': 'skill',
  'skills.restore': 'skill',
  'rules.change': 'rule_change',
  'rules.grant': 'rule_change',
  'rules.propose-mandate': 'rule_change',
  'instructions.edit': 'prompt',
};

// A few reflections that say something new are worth more than one on each moment.
const MAX_ACTIONS: Readonly<Record<string, number>> = { 'moments.reflect': 3 };

// The tasks feature as the standard distribution wires it, on the model chosen for tasks.
export function buildNixieTasks(options: NixieTasksOptions) {
  const { prices, ...wiring } = options;

  return createTasks({
    ...wiring,
    family: QUESTION_FAMILY,
    maxActions: MAX_ACTIONS,
    findPrice: prices.findPrice,
    hasPrices: (wired) => prices.hasPrices(wired, { role: 'task' }),
  });
}
