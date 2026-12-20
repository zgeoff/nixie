import { formatClockText, pollingLoop, toThreadRef } from '@heynixie/agent';
import type { ModelProvider, Thread, WriteUpdate } from '@heynixie/agent';
import { CONVERSATION_THREAD_ID, MESSAGE_SUBJECT_TYPE, conversation } from '@heynixie/conversation';
import { DEFAULT_OWNER_NAME, instructions } from '@heynixie/instructions';
import type {
  Clock,
  IDSource,
  ServiceContext,
  UntypedCapability,
  WiredRead,
} from '@heynixie/kernel';
import {
  MEMORY_ASSISTANT_REACH,
  MEMORY_SEARCH_OWNER,
  makeMemoryContext,
  memory,
} from '@heynixie/memory';
import type { ProviderProfile } from '@heynixie/model-provider';
import type { ModelRole, RoleProfile } from '@heynixie/models';
import { reminders } from '@heynixie/reminders';
import type { Search } from '@heynixie/search';
import { skills } from '@heynixie/skills';
import { TASK_SENDER } from '@heynixie/tasks';
import type { CarriedJob } from '@heynixie/tasks';
import { time } from '@heynixie/time';
import invariant from 'tiny-invariant';
import { CODE_REACH, buildCodeFeature } from '../code/build-code-feature.ts';
import type { NixieCodeRunner } from '../code/build-code-feature.ts';
import { buildNixieConversation } from '../conversation/build-nixie-conversation.ts';
import { NOTEBOOK_REACH, buildNixieNotebook } from '../notebook/build-nixie-notebook.ts';
import type { Actors } from '../start/types.ts';
import { buildNixieTasks } from '../tasks/build-nixie-tasks.ts';
import type { NixieTaskPrices } from '../tasks/build-nixie-tasks.ts';
import { pickTaskTools } from '../tasks/pick-task-tools.ts';
import { fillOwnerName } from '../tools/fill-owner-name.ts';
import { makeToolSurface } from '../tools/make-tool-surface.ts';
import { renderOutsideText } from '../tools/render/render-outside-text.ts';
import type { ToolSurfaceOptions } from '../tools/types.ts';
import { makeBoundCapability } from './make-bound-capability.ts';
import { makeNoticeOutbox } from './make-notice-outbox.ts';
import { pickWiredPlaces } from './pick-wired-places.ts';
import { readRoleModel } from './read-role-model.ts';

// Where each request's model comes from: the role's effective profile in the models feature, and
// a provider built for that profile.
interface NixieModelSource {
  readonly readRole: (wired: WiredRead, role: ModelRole) => Promise<RoleProfile<ProviderProfile>>;
  readonly makeProvider: (profile: ProviderProfile) => ModelProvider;
}

export interface NixieAssistantOptions {
  // The owner's IANA zone, read on each use.
  readonly zone: () => string;

  // The owner's configured name, or null when none is set.
  readonly ownerName: string | null;

  // null runs no turn, for install, import and a host with no model; the transcript stays readable.
  readonly model: NixieModelSource | null;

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

  // The host's one search, whose memory share indexes and finds memory items.
  readonly search: Search;

  // Gets each step of every thread's running turn as the loop takes it, such as the conversation's
  // previews for the served live stream. Left out, nobody watches.
  readonly onUpdate?: WriteUpdate;

  // Operations of a feature a test adds to the plan, which the conversation's tools reach too.
  readonly addedReach?: readonly string[];
}

// The reminder operations the assistant's tools reach, as v1's reminder tools did. Forgetting a
// reminder stays with the owner.
const REMINDERS_REACH = [
  'reminders.set',
  'reminders.list',
  'reminders.reschedule',
  'reminders.cancel',
] as const;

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
  'tasks.questions',
] as const;

// The kernel operations the conversation reaches, beside those of its features. A task's own
// capability reaches the withdraw too.
const KERNEL_REACH = ['kernel.withdraw'] as const;

// What nixie did and why, which only the conversation reads. A result's value stays the owner's.
const ACTIVITY_REACH = ['kernel.activity'] as const;

// The rules operations the conversation reaches: only the conversation proposes a mandate, as in v1.
// Writing and changing rules stays the owner's.
const RULES_REACH = ['rules.list-standing', 'rules.propose-mandate'] as const;

// The operations the conversation's tools reach. They reach the code operations only with a code
// runner, as v1 offered the code tools only when a code image was set. A task may be given only the
// regular reach, so an operation listed here alone stays the conversation's.
export const ASSISTANT_REACH = [
  ...REGULAR_REACH,
  ...CODE_REACH,
  ...TASKS_REACH,
  ...KERNEL_REACH,
  ...ACTIVITY_REACH,
  ...RULES_REACH,
] as const;

// tasks.send shares its tool name with tasks.message, so only a task's own capability holds it.
export const TASK_ONLY_OPERATIONS = ['tasks.send'] as const;

// The sender name a late notice carries in the conversation.
const NOTICE_SENDER = 'notices';

// What a context source may run for a thread: the memory each turn starts with.
const CONTEXT_OPERATIONS = ['memory.context'];

// The subject types whose commits give the conversation work: its messages, and a resume or a
// let-through, which records its change on a hold.
const CONVERSATION_WAKES = [MESSAGE_SUBJECT_TYPE, 'kernel.hold'];

// The assistant half of the standard distribution: the conversation and each task as the agent
// service's threads, their tools, and the outbox for late results. The capabilities and the short
// IDs come from the agent service's context once the host has started.
export function buildNixieAssistant(actors: Actors, options: NixieAssistantOptions) {
  const held: { context: ServiceContext | null; capability: UntypedCapability | null } = {
    context: null,
    capability: null,
  };

  const readContext = (): ServiceContext => {
    invariant(held.context !== null, 'the assistant was used before its service started');

    return held.context;
  };

  const inbox = conversation({ threadOnlySenders: [NOTICE_SENDER] });
  const ownerName = options.ownerName ?? DEFAULT_OWNER_NAME;
  const instructing = instructions();

  const reminding = reminders({
    deliver: inbox.deliverFrom('reminders'),
    readZone: options.zone,
    seesAll: (actor) => actor.id === actors.owner.id,
  });

  const skilling = skills({
    assistantActorID: actors.assistant.id,
    renderOutsideText,
    conversationThreadID: CONVERSATION_THREAD_ID,
  });

  const surfaceOptions: ToolSurfaceOptions = {
    gate: skilling.gate,
    shortIDs: {
      readShortID: (subject, wired) => readContext().shortIDs.readShortID(subject, wired),
      resolve: (shortID, wired) => readContext().shortIDs.resolve(shortID, wired),
    },
    zone: options.zone,
    collectResultMarks: skilling.collectResultMarks,
  };

  const hasRunner = options.codeRunner !== null;
  const regularReach = hasRunner ? [...REGULAR_REACH, ...CODE_REACH] : REGULAR_REACH;

  const reach = hasRunner
    ? ASSISTANT_REACH
    : ASSISTANT_REACH.filter((operation) => !CODE_REACH.some((code) => code === operation));

  // The conversation's capability, made on its first use, once every service has started.
  const capability = makeBoundCapability(() => {
    if (held.context === null) {
      return null;
    }

    held.capability ??= held.context.capability(
      actors.assistant.id,
      [...reach, ...(options.addedReach ?? [])],
      [toThreadRef(CONVERSATION_THREAD_ID)],
    );

    return held.capability;
  });

  const places = pickWiredPlaces(reach);
  const keeping = buildNixieNotebook({ assistantActorID: actors.assistant.id });
  const telling = time({ zone: options.zone });

  const remembering = memory({
    search: options.search.for(MEMORY_SEARCH_OWNER.owner),
    isOwner: (actor) => actor.id === actors.owner.id,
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
    ...reminding.feature.operations,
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
    readZone: options.zone,
    readLastOwnerMessageAtMs: (wired) => inbox.readLastMessageAtMs(wired, actors.owner.id),
    prices: options.prices,
    ids: options.ids,
    ...(options.readCarriedJob === undefined ? {} : { readCarriedJob: options.readCarriedJob }),
  });

  const thread = buildAssistantThread(inbox, capability, options, () =>
    instructing.renderSession({ owner: { name: ownerName }, places }),
  );

  const source = options.model;

  // With no model the service still owns the transcript and agent.thread, which install and
  // import need, and runs no thread.
  const agent = pollingLoop.create({
    actorID: actors.assistant.id,
    readModel: (wired, threadID) => {
      if (source === null) {
        return Promise.resolve(null);
      }

      const role: ModelRole = threadID === CONVERSATION_THREAD_ID ? 'conversation' : 'task';

      return readRoleModel({
        readRole: (at) => source.readRole(at, role),
        runRead: (work) => work(wired),
        makeProvider: source.makeProvider,
      });
    },
    readContext: () => [skilling.catalog, makeMemoryContext({ includesThread: () => true })],
    contextOperations: CONTEXT_OPERATIONS,
    zone: options.zone(),
    ownerName,
    ...(options.onUpdate === undefined ? {} : { onUpdate: options.onUpdate }),
    buildSurface: (shortIDs) => (forThread) => {
      const surface = makeToolSurface({ ...surfaceOptions, shortIDs })(forThread);

      return { specs: () => fillOwnerName(surface.specs(), ownerName), use: surface.use };
    },
    threads: (context) => {
      held.context = context;

      tasked.bindCapability((taskReach, cause) =>
        context.capability(actors.assistant.id, taskReach, cause),
      );

      return source === null
        ? { fixed: [], pools: [] }
        : {
            fixed: [
              {
                threadID: CONVERSATION_THREAD_ID,
                build: () => thread,
                wakesOn: { subjectTypes: CONVERSATION_WAKES },

                // The conversation goes on answering during a pause, and its sends wait for the
                // resume.
                runsWhileHeld: true,
              },
            ],
            pools: [tasked.pool],
          };
    },
  });

  tasked.bindRuntime(agent.runtime);

  const outbox = makeNoticeOutbox({
    inboxes: [inbox.threadInbox(NOTICE_SENDER), tasked.threadInbox(NOTICE_SENDER)],

    // A task's call names the conversation in its cause only when the conversation started it, so
    // the task's own thread, or its starter once the task ends, is asked first.
    resolvers: [tasked.resolveNoticeThread, inbox.resolveNoticeThread],
    capability,
    surface: surfaceOptions,
    ownerName: options.ownerName,
    clock: options.clock,
  });

  return {
    features: [
      inbox.feature,
      skilling.feature,
      keeping,
      remembering,
      instructing.feature,
      telling,
      reminding.feature,
      coding,
      tasked.feature,
    ] as const,
    agent,
    outbox,
    runtime: agent.runtime,

    // Readable once the host has started, which is before any action meets the policy.
    readShortID: surfaceOptions.shortIDs.readShortID,

    // The operations the conversation's tools reach.
    reach,

    // The tools a task may hold, which an import checks each carried task against.
    taskToolNames: grantableTools.map((tool) => tool.name),

    // The same tools with the operation each runs, so an import can map a renamed v1 tool.
    taskTools: grantableTools.map((tool) => ({ name: tool.name, operation: tool.operation })),
  };
}

// v1's words under the conversation's prompt while the idle clock is on, so the model knows why a
// bare time reaches it.
const IDLE_WAKE_SENTENCE = 'The clock occasionally wakes you when nothing else has.';

function buildAssistantThread(
  inbox: ReturnType<typeof conversation>,
  capability: UntypedCapability,
  options: NixieAssistantOptions,
  renderSystem: () => string,
): Thread {
  const wakeAfterMs = options.wakeAfterMs;

  const built = buildNixieConversation(inbox, capability, {
    canEndSilently: wakeAfterMs !== null,
    ...(wakeAfterMs === null
      ? {}
      : {
          idleWake: {
            afterMs: wakeAfterMs,
            renderText: (nowMs: number) => formatClockText(nowMs, options.zone()),
          },
        }),
  });

  return {
    ...built,
    hasHeadsUp: true,

    // v1's conversation retried a transient model failure with no end, and capped no turn's
    // requests; a task keeps the loop's limits.
    keepsRetrying: true,
    requestLimit: null,
    get system() {
      return wakeAfterMs === null ? renderSystem() : `${renderSystem()}\n\n${IDLE_WAKE_SENTENCE}`;
    },
  };
}
