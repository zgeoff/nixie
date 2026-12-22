import type { Deliver } from '@heynixie/agent';
import { createDeferred } from '@heynixie/kernel';
import type { WiredReadPort } from '@heynixie/kernel';
import type { ModelRole, PricedAnswer } from '@heynixie/models';
import { createPolledTasks } from '@heynixie/tasks';
import type {
  CarriedJob,
  MakeCapability,
  PolledTaskTool,
  QuestionFamily,
  RenderTaskSystem,
  TaskIDs,
  TranscriptEraser,
} from '@heynixie/tasks';
import { renderOutsideText } from '../tools/render/render-outside-text.ts';

// The models feature's prices, read for a role inside the caller's transaction.
export interface NixieTaskPrices {
  readonly priceAnswer: WiredReadPort<[role: ModelRole, answer: PricedAnswer], number | null>;
  readonly hasPrices: WiredReadPort<[role: ModelRole], boolean>;
}

export interface NixieTasksOptions {
  // Delivers a task's report and messages into the conversation.
  readonly deliver: Deliver;

  // The regular tools a task can use now, which leave out every tasks operation.
  readonly taskTools: readonly PolledTaskTool[];

  // Every regular tool a job may be granted, such as one whose runner this deployment lacks.
  readonly grantableTools: readonly PolledTaskTool[];
  readonly system: RenderTaskSystem;
  readonly readZone: () => string;
  readonly readLastOwnerMessageAtMs: WiredReadPort<[], number | null>;
  readonly prices: NixieTaskPrices;

  // The ID source the host draws from.
  readonly ids: TaskIDs;

  // What a one-time import carries over into each job it schedules. A running start leaves it out.
  readonly readCarriedJob?: () => CarriedJob | null;
}

// The family each question lists under for the assistant, in v1's words. Every other operation's
// question is an action.
const QUESTION_FAMILY: Readonly<Record<string, QuestionFamily>> = {
  'skills.write': 'skill',
  'skills.edit': 'skill',
  'skills.retire': 'skill',
  'rules.change': 'rule_change',
};

// The tasks feature as the standard distribution wires it: priced by the task role's profile, and
// with the capability and the loop's runtime that arrive once the host binds and the loop is built.
export function buildNixieTasks(options: NixieTasksOptions) {
  const makeCapability = createDeferred<MakeCapability>();
  const runtime = createDeferred<TranscriptEraser>();

  const tasked = createPolledTasks({
    makeCapability,
    runtime,
    deliver: options.deliver,
    taskTools: options.taskTools,
    grantableTools: options.grantableTools,
    system: options.system,
    renderOutsideText,
    readZone: options.readZone,
    readLastOwnerMessageAtMs: options.readLastOwnerMessageAtMs,
    ids: options.ids,
    family: QUESTION_FAMILY,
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
