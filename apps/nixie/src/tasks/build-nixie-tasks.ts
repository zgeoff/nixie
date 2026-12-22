import type { WiredReadPort } from '@heynixie/kernel';
import type { ModelRole, PricedAnswer } from '@heynixie/models';
import { createTasks } from '@heynixie/tasks';
import type { CreateTasksOptions, QuestionFamily } from '@heynixie/tasks';

// The models feature's prices, read for a role inside the caller's transaction.
export interface NixieTaskPrices {
  readonly priceAnswer: WiredReadPort<[role: ModelRole, answer: PricedAnswer], number | null>;
  readonly hasPrices: WiredReadPort<[role: ModelRole], boolean>;
}

export interface NixieTasksOptions extends Omit<
  CreateTasksOptions,
  'family' | 'priceAnswer' | 'hasPrices'
> {
  readonly prices: NixieTaskPrices;
}

// The family each question lists under for the assistant, in v1's words. Every other operation's
// question is an action.
const QUESTION_FAMILY: Readonly<Record<string, QuestionFamily>> = {
  'skills.write': 'skill',
  'skills.edit': 'skill',
  'skills.retire': 'skill',
  'rules.change': 'rule_change',
  'rules.grant-task': 'rule_change',
};

// The tasks feature as the standard distribution wires it, priced by the task role's profile.
export function buildNixieTasks(options: NixieTasksOptions) {
  const { prices, ...wiring } = options;

  return createTasks({
    ...wiring,
    family: QUESTION_FAMILY,
    priceAnswer: (wired, usage, source, startedAtMs) =>
      prices.priceAnswer(wired, 'task', { usage, source, startedAtMs }),
    hasPrices: (wired) => prices.hasPrices(wired, 'task'),
  });
}
