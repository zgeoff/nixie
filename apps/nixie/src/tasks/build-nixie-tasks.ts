import type { WiredReadPort } from '@heynixie/kernel';
import type { AskedModel, ModelRole, PricedAnswer } from '@heynixie/models';
import { tasks } from '@heynixie/tasks';
import type { CarriedJob, RenderTaskSystem, TaskIDs, TaskTool } from '@heynixie/tasks';

// The models feature's prices, read for a role inside the caller's transaction.
export interface NixieTaskPrices {
  readonly priceAnswer: WiredReadPort<
    [role: ModelRole, answer: PricedAnswer, asked: AskedModel | null],
    number | null
  >;
  readonly hasPrices: WiredReadPort<[role: ModelRole, asked: AskedModel | null], boolean>;
}

export interface NixieTasksOptions {
  // The thread that hears a task's report and messages.
  readonly homeThreadID: string;

  // The regular tools a task can use now, which leave out every tasks operation.
  readonly taskTools: readonly TaskTool[];

  // Every regular tool a job may be granted, such as one whose runner this deployment lacks.
  readonly grantableTools: readonly TaskTool[];
  readonly system: RenderTaskSystem;
  readonly readZone: () => string;
  readonly readLastOwnerMessageAtMs: WiredReadPort<[], number | null>;
  readonly prices: NixieTaskPrices;

  // The ID source the host draws from.
  readonly ids: TaskIDs;

  // What a one-time import carries over into each job it schedules. A running start leaves it out.
  readonly readCarriedJob?: () => CarriedJob | null;
}

// The tasks feature as the standard distribution wires it: each task is a thread of the threads
// service, priced by the task role's profile.
export function buildNixieTasks(options: NixieTasksOptions) {
  const { prices, ...rest } = options;

  return tasks({
    ...rest,
    isOnThreads: true,
    priceAnswer: (wired, answer) => prices.priceAnswer(wired, 'task', answer, answer.model),
    hasPrices: (wired, model) => prices.hasPrices(wired, 'task', model),
  });
}
