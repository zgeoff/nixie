import type { Deliver } from '@heynixie/agent';
import type { WiredReadPort } from '@heynixie/kernel';
import type { ModelRole, PricedAnswer } from '@heynixie/models';
import { tasks } from '@heynixie/tasks';
import type { CarriedJob, RenderTaskSystem, TaskIDs, TaskTool, Timers } from '@heynixie/tasks';

// The models feature's prices, read for a role inside the caller's transaction.
export interface NixieTaskPrices {
  readonly priceAnswer: WiredReadPort<[role: ModelRole, answer: PricedAnswer], number | null>;
  readonly hasPrices: WiredReadPort<[role: ModelRole], boolean>;
}

export interface NixieTasksOptions {
  // Delivers a task's report and messages into the conversation.
  readonly deliver: Deliver;

  // The regular tools a task can use now, which leave out every tasks operation.
  readonly taskTools: readonly TaskTool[];

  // Every regular tool a job may be granted, such as one whose runner this deployment lacks.
  readonly grantableTools: readonly TaskTool[];
  readonly system: RenderTaskSystem;
  readonly timers: Timers;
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
    priceAnswer: (wired, usage, source, startedAtMs) =>
      prices.priceAnswer(wired, 'task', { usage, source, startedAtMs }),
    hasPrices: (wired) => prices.hasPrices(wired, 'task'),
  });
}
