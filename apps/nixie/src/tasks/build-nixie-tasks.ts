import type { Deliver } from '@heynixie/agent';
import { createDeferred } from '@heynixie/kernel';
import type { WiredReadPort } from '@heynixie/kernel';
import type { ModelRole, PricedAnswer } from '@heynixie/models';
import { tasks } from '@heynixie/tasks';
import type {
  CarriedJob,
  MakeCapability,
  RenderTaskSystem,
  TaskIDs,
  TaskTool,
  Timers,
  TranscriptEraser,
} from '@heynixie/tasks';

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

  // Runs each task on the threads and agent services.
  readonly isOnThreads?: true;

  // The ID source the host draws from.
  readonly ids: TaskIDs;

  // What a one-time import carries over into each job it schedules. A running start leaves it out.
  readonly readCarriedJob?: () => CarriedJob | null;
}

// The tasks feature as the standard distribution wires it: priced by the task role's profile, and
// with the capability and the loop's runtime that arrive once the host binds and the loop is built.
export function buildNixieTasks(options: NixieTasksOptions) {
  const makeCapability = createDeferred<MakeCapability>();
  const runtime = createDeferred<TranscriptEraser>();

  const tasked = tasks({
    ...(options.isOnThreads === undefined ? {} : { isOnThreads: options.isOnThreads }),
    makeCapability,
    runtime,
    deliver: options.deliver,
    taskTools: options.taskTools,
    grantableTools: options.grantableTools,
    system: options.system,
    timers: options.timers,
    readZone: options.readZone,
    readLastOwnerMessageAtMs: options.readLastOwnerMessageAtMs,
    ids: options.ids,
    ...(options.readCarriedJob === undefined ? {} : { readCarriedJob: options.readCarriedJob }),
    priceAnswer: (wired, usage, source, startedAtMs) =>
      options.prices.priceAnswer(wired, 'task', { usage, source, startedAtMs }),
    hasPrices: (wired) => options.prices.hasPrices(wired, 'task'),
  });

  return {
    ...tasked,
    bindCapability: makeCapability.resolve,
    bindRuntime: runtime.resolve,
  };
}
