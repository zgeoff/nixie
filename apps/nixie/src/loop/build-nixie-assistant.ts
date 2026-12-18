import type {
  ContextSource,
  Harness,
  IdleWake,
  ModelProvider,
  SendOut,
  Thread,
} from '@heynixie/agent';
import { CONVERSATION_THREAD_ID, conversation } from '@heynixie/conversation';
import type { ConversationOptions } from '@heynixie/conversation';
import { DEFAULT_OWNER_NAME, instructions } from '@heynixie/instructions';
import type {
  Actor,
  Clock,
  IDSource,
  ShortIDs,
  SubjectRef,
  UntypedCapability,
  WiredRead,
} from '@heynixie/kernel';
import { MEMORY_ASSISTANT_REACH, makeMemoryContext, memory } from '@heynixie/memory';
import type { MemoryContextOptions } from '@heynixie/memory';
import { agent, formatClockText, inactiveModelLoop, modelLoop } from '@heynixie/model-loop';
import type { CopyLimits, WriteUpdate } from '@heynixie/model-loop';
import type { ProviderProfile } from '@heynixie/model-provider';
import type { ModelRole, RoleProfile } from '@heynixie/models';
import { skills } from '@heynixie/skills';
import { TASKS_TIMER_TOPIC, TASK_SENDER } from '@heynixie/tasks';
import type { CarriedJob } from '@heynixie/tasks';
import { time } from '@heynixie/time';
import invariant from 'tiny-invariant';
import { CODE_REACH, buildCodeFeature } from '../code/build-code-feature.ts';
import type { NixieCodeRunner } from '../code/build-code-feature.ts';
import {
  MESSAGE_TYPES,
  OWNER_ONLY_SENDERS,
  buildNixieConversation,
} from '../conversation/build-nixie-conversation.ts';
import { NOTEBOOK_REACH, buildNixieNotebook } from '../notebook/build-nixie-notebook.ts';
import { REMINDERS_REACH, buildNixieReminders } from '../reminders/build-nixie-reminders.ts';
import { buildNixieTasks } from '../tasks/build-nixie-tasks.ts';
import type { NixieTaskPrices } from '../tasks/build-nixie-tasks.ts';
import { pickTaskTools } from '../tasks/pick-task-tools.ts';
import { makeToolSurface } from '../tools/make-tool-surface.ts';
import { renderOutsideText } from '../tools/render/render-outside-text.ts';
import type { ToolSurfaceOptions } from '../tools/types.ts';
import { makeBoundCapability } from './make-bound-capability.ts';
import { makeMessageWording } from './make-message-wording.ts';
import { makeNoticeOutbox } from './make-notice-outbox.ts';
import { pickWiredPlaces } from './pick-wired-places.ts';
import { readRoleModel } from './read-role-model.ts';

// Where each request's model comes from: the role's effective profile in the models feature, and
// a provider built for that profile.
interface NixieModelSource {
  readonly readRole: (wired: WiredRead, role: ModelRole) => Promise<RoleProfile<ProviderProfile>>;
  readonly makeProvider: Harness<ProviderProfile>;

  // Sends with the profile's credential on the request, or null while it can't.
  readonly sendFor: (wired: WiredRead, profile: ProviderProfile) => Promise<SendOut | null>;
}

export interface NixieAssistantOptions {
  // The owner's IANA zone, read on each use.
  readonly zone: () => string;

  // The owner's configured name, or null when none is set.
  readonly ownerName: string | null;

  // How long copies of model requests stay. Left out, nixie keeps none.
  readonly copies?: CopyLimits;

  // null runs no turn, for install, import and a host with no model; the transcript stays readable.
  readonly model: NixieModelSource | null;

  // Names the device each of the owner's messages came from.
  readonly readSessionLabel: NonNullable<ConversationOptions['readSessionLabel']>;

  // The models feature's prices, which meter each task's dollar limit.
  readonly prices: NixieTaskPrices;

  // The ID source the host draws from.
  readonly ids: IDSource;

  // What a one-time import carries over into each job it schedules. A running start leaves it out.
  readonly readCarriedJob?: () => CarriedJob | null;

  // How long the conversation idles before the clock wakes it, as v1's conversation.wake_after. null
  // keeps the clock off.
  readonly wakeAfterMs: number | null;

  // Where the model's code runs. null refuses every code run, and says nixie has no code image.
  readonly codeRunner: NixieCodeRunner | null;

  // The clock the code feature stamps its records with.
  readonly clock: Clock;

  // Polls each thread from the loop, as before the threads service. Only a comparison sets it.
  readonly isPolled?: true;

  // Gets each step of every thread's running turn as the loop takes it, such as the conversation's
  // previews for the served live stream. Left out, nobody watches.
  readonly onUpdate?: WriteUpdate;
}

// What the host hands the assistant once it binds.
export interface AssistantBinding {
  // The assistant actor's capability over the operations its tools reach, with the conversation
  // thread in its cause.
  readonly capability: UntypedCapability;
  readonly shortIDs: ShortIDs;

  // The installation's assistant actor, whose skill changes land in the assistant's own layer.
  readonly assistantActorID: string;

  // The owner's actor, whose messages a task waits on and who sees every reminder.
  readonly ownerActorID: string;

  // The assistant actor's capability over the operations a task run reaches, with the run's cause.
  readonly capabilityFor: (
    reach: readonly string[],
    cause: readonly SubjectRef[],
  ) => UntypedCapability;

  // Runs reads through the host outside any transaction the loop holds.
  readonly runRead: <T>(work: (wired: WiredRead) => Promise<T>) => Promise<T>;

  // memory.context as the assistant under a thread's cause, for the memory each turn starts with.
  readonly readMemoryContext: (
    input: Parameters<MemoryContextOptions['act']>[0],
    cause: readonly SubjectRef[],
  ) => ReturnType<MemoryContextOptions['act']>;
}

// The operations the assistant's regular tools reach, which a task may be given too. skills.list,
// notebook.versions and the instructions operations stay the owner's, as in v1.
const REGULAR_REACH = [
  ...NOTEBOOK_REACH,
  'skills.read',
  'skills.write',
  'skills.edit',
  'skills.retire',
  'time.now',
  ...REMINDERS_REACH,
  ...MEMORY_ASSISTANT_REACH,
] as const;

// The tasks operations the conversation reaches. tasks.send is a task's own, and forgetting a task
// or a job, raising a task's limits and setting the limits stay the owner's, as in v1.
const TASKS_REACH = [
  'tasks.start',
  'tasks.list',
  'tasks.stop',
  'tasks.schedule',
  'tasks.jobs',
  'tasks.unschedule',
  'tasks.message',
] as const;

// The operations the conversation's tools reach. They reach the code operations only with a code
// runner, as v1 offered the code tools only when a code image was set. A task may be given only the
// regular reach, so an operation listed here alone stays the conversation's.
export const ASSISTANT_REACH = [...REGULAR_REACH, ...CODE_REACH, ...TASKS_REACH] as const;

// tasks.send shares its tool name with tasks.message, so only a task's own capability holds it.
export const TASK_ONLY_OPERATIONS = ['tasks.send'] as const;

// The scheduling topic of the tasks feature's job timers.

// The sender name a late notice carries in the conversation.
const NOTICE_SENDER = 'notices';

// v1's words under the conversation's prompt while the idle clock is on, so the model knows why a
// bare time reaches it.
const IDLE_WAKE_SENTENCE = 'The clock occasionally wakes you when nothing else has.';

// The assistant half of the standard distribution: the conversation and each task as the loop's
// threads, their tools, one scheduler for reminders and jobs, and the outbox for late results. The
// capabilities and the short IDs arrive at bind, once the host exists.
export function buildNixieAssistant(options: NixieAssistantOptions) {
  let binding: AssistantBinding | null = null;
  const capability = makeBoundCapability(() => binding?.capability ?? null);

  const taskOnly = makeBoundCapability(
    () => binding?.capabilityFor(TASK_ONLY_OPERATIONS, []) ?? null,
  );

  const isPolled = options.isPolled === true;
  const ownerName = options.ownerName ?? DEFAULT_OWNER_NAME;
  const instructing = instructions();
  const idleWake = buildIdleWake(options);

  const renderConversation = () => {
    const system = instructing.renderSession({ owner: { name: ownerName }, places });

    return idleWake === undefined ? system : `${system}\n\n${IDLE_WAKE_SENTENCE}`;
  };

  const inbox = conversation({
    threadOnlySenders: [NOTICE_SENDER],
    readSessionLabel: options.readSessionLabel,
    ...(isPolled
      ? {}
      : {
          running: {
            system: () => Promise.resolve(renderConversation()),
            ...(idleWake === undefined ? {} : { idleWake }),
            messageTypes: MESSAGE_TYPES,
            ownerOnlySenders: OWNER_ONLY_SENDERS,
          },
        }),
  });

  let onTaskDue: ReturnType<typeof buildNixieTasks>['onDue'] | null = null;

  const reminding = buildNixieReminders({
    deliver: inbox.deliverFrom('reminders'),
    seesAll: (actor: Actor) => actor.id === readBinding(binding).ownerActorID,
    handlers: {
      [TASKS_TIMER_TOPIC]: (tx, due) => {
        invariant(onTaskDue !== null, 'a job timer came due before tasks was built');

        return onTaskDue(tx, due);
      },
    },
  });

  const skilling = skills({
    readAssistantActorID: () => readBinding(binding).assistantActorID,
    renderOutsideText,
    conversationThreadID: CONVERSATION_THREAD_ID,
  });

  const surfaceOptions: ToolSurfaceOptions = {
    gate: skilling.gate,
    shortIDs: {
      readShortID: (subject, wired) => readBinding(binding).shortIDs.readShortID(subject, wired),
      resolve: (shortID, wired) => readBinding(binding).shortIDs.resolve(shortID, wired),
    },
    zone: options.zone,
    collectResultMarks: skilling.collectResultMarks,
  };

  const hasRunner = options.codeRunner !== null;
  const regularReach = hasRunner ? [...REGULAR_REACH, ...CODE_REACH] : REGULAR_REACH;

  const reach = hasRunner
    ? ASSISTANT_REACH
    : ASSISTANT_REACH.filter((operation) => !CODE_REACH.some((code) => code === operation));

  const places = pickWiredPlaces(reach);

  const keeping = buildNixieNotebook({
    readAssistantActorID: () => readBinding(binding).assistantActorID,
  });

  const telling = time({ zone: options.zone });

  const remembering = memory({
    isOwner: (actor) => actor.id === binding?.ownerActorID,
  });

  const coding = buildCodeFeature({
    runner: options.codeRunner ?? undefined,
    deliver: inbox.deliverFrom('code'),
    clock: options.clock,
    homeThreadID: CONVERSATION_THREAD_ID,
  });

  // A job may be granted the code tools whether or not a runner is set, so an imported or
  // scheduled job keeps its grant; a run is offered only the tools it can use now.
  const regularOperations = {
    ...keeping.operations,
    ...skilling.feature.operations,
    ...telling.operations,
    ...reminding.features[1].operations,
    ...coding.operations,
    ...remembering.operations,
  };

  const grantableTools = pickTaskTools([...REGULAR_REACH, ...CODE_REACH], regularOperations);
  const usableTools = pickTaskTools(regularReach, regularOperations);

  const tasked = buildNixieTasks({
    deliver: inbox.deliverFrom(TASK_SENDER),
    taskTools: usableTools,
    grantableTools,
    system: (task) => instructing.renderTask({ owner: { name: ownerName }, task }),
    timers: reminding.timers,
    ...(isPolled ? {} : { isOnThreads: true }),
    readZone: options.zone,
    readLastOwnerMessageAtMs: (wired) =>
      inbox.readLastMessageAtMs(wired, readBinding(binding).ownerActorID),
    prices: options.prices,
    ids: options.ids,
    ...(options.readCarriedJob === undefined ? {} : { readCarriedJob: options.readCarriedJob }),
  });

  onTaskDue = tasked.onDue;

  const source = options.model;

  const readModel = (role: ModelRole) =>
    source === null
      ? Promise.resolve(null)
      : readRoleModel({
          readRole: (wired) => source.readRole(wired, role),
          runRead: (work) => readBinding(binding).runRead(work),
          sendFor: source.sendFor,
        });

  const context: ContextSource[] = [
    skilling.catalog,

    (query, signal) =>
      makeMemoryContext({
        act: (input) => readBinding(binding).readMemoryContext(input, query.cause),
        includesThread: () => true,
      })(query, signal),
  ];

  const reading = {
    context,
    timeZone: options.zone(),
    ownerName,
    ...(options.onUpdate === undefined ? {} : { onUpdate: options.onUpdate }),
  };

  // Both services, and the operations each kind of thread may do at most.
  const buildThreading = () => ({
    agent: agent({
      harness: source?.makeProvider ?? refuseModel,
      ...(options.copies === undefined ? {} : { copies: options.copies }),
      ...reading,
      models: (feature) => {
        const role = feature === 'tasks' ? 'task' : 'conversation';

        return readModel(role);
      },
      surface: {
        tools: makeToolSurface(surfaceOptions),
        wordMessage: makeMessageWording({
          capabilities: [capability, taskOnly],
          surface: surfaceOptions,
          ownerName: options.ownerName,
        }),
      },
    }),
    operationsFor: (kind: string): readonly string[] =>
      kind === 'tasks'
        ? [...usableTools.map((tool) => tool.operation), ...TASK_ONLY_OPERATIONS]
        : reach,
  });

  const buildPolledLoop = () =>
    source === null
      ? inactiveModelLoop()
      : modelLoop({
          ...reading,
          modelFor: async (asking) => {
            const role = asking.threadID === CONVERSATION_THREAD_ID ? 'conversation' : 'task';

            const chosen = await readModel(role);

            return chosen === null
              ? null
              : {
                  provider: source.makeProvider(chosen.profile, chosen.send),
                  contextWindow: chosen.contextWindow,
                  ...(chosen.isCurrent === undefined ? {} : { isCurrent: chosen.isCurrent }),
                };
          },
          threads: [buildAssistantThread(inbox, capability, options, renderConversation)],
          pools: [tasked.pool],
          tools: makeToolSurface(surfaceOptions),
          system: '',
        });

  const threading = isPolled ? null : buildThreading();
  const loop = isPolled ? buildPolledLoop() : null;

  if (loop !== null) {
    tasked.bindRuntime(loop.runtime);
  }

  const outbox = makeNoticeOutbox({
    inboxes: [inbox.threadInbox(NOTICE_SENDER), tasked.threadInbox(NOTICE_SENDER)],

    // A task's call names the conversation in its cause only when the conversation started it, so
    // the task's own thread, or its starter once the task ends, is asked first.
    resolvers: [tasked.resolveNoticeThread, inbox.resolveNoticeThread],
    capabilities: [capability, taskOnly],
    surface: surfaceOptions,
    ownerName: options.ownerName,
  });

  return {
    features: [
      inbox.feature,
      ...(loop === null ? [] : [loop.feature]),
      skilling.feature,
      keeping,
      remembering,
      instructing.feature,
      telling,
      ...reminding.features,
      coding,
      tasked.feature,
    ] as const,
    outbox,
    threading,

    // The operations the conversation's tools reach.
    reach,

    // The tools a task may hold, which an import checks each carried task against.
    taskToolNames: grantableTools.map((tool) => tool.name),

    // The same tools with the operation each runs, so an import can map a renamed v1 tool.
    taskTools: grantableTools.map((tool) => ({ name: tool.name, operation: tool.operation })),
    readActorIDs: () => {
      const bound = readBinding(binding);

      return { owner: bound.ownerActorID, assistant: bound.assistantActorID };
    },
    bind: (bound: AssistantBinding) => {
      binding = bound;

      tasked.bindCapability(bound.capabilityFor);
    },
  };
}

// Passes the time to the conversation once nothing else has woken it for a while.
function buildIdleWake(
  options: Pick<NixieAssistantOptions, 'wakeAfterMs' | 'zone'>,
): IdleWake | undefined {
  const wakeAfterMs = options.wakeAfterMs;

  return wakeAfterMs === null
    ? undefined
    : { afterMs: wakeAfterMs, renderText: (nowMs) => formatClockText(nowMs, options.zone()) };
}

function readBinding(binding: AssistantBinding | null): AssistantBinding {
  invariant(binding !== null, 'the assistant was used before the host bound it');

  return binding;
}

// With no model every turn waits, so nothing asks for one.
function refuseModel(): ModelProvider {
  throw new Error('this host runs no model');
}

function buildAssistantThread(
  inbox: ReturnType<typeof conversation>,
  capability: UntypedCapability,
  options: NixieAssistantOptions,
  renderConversation: () => string,
): Thread {
  const idleWake = buildIdleWake(options);

  const built = buildNixieConversation(inbox, capability, {
    canEndSilently: idleWake !== undefined,
    ...(idleWake === undefined ? {} : { idleWake }),
  });

  return {
    ...built,
    hasHeadsUp: true,

    // v1's conversation retried a transient model failure with no end, and capped no turn's
    // requests; a task keeps the loop's limits.
    keepsRetrying: true,
    requestLimit: null,
    get system() {
      return renderConversation();
    },
  };
}
