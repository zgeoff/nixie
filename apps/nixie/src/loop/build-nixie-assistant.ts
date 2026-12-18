import type {
  CopyLimits,
  Harness,
  IdleWake,
  ModelProvider,
  SendOut,
  WriteUpdate,
} from '@heynixie/agent';
import { agent, formatClockText } from '@heynixie/agent';
import { CONVERSATION_THREAD_ID, conversation } from '@heynixie/conversation';
import type { ConversationOptions } from '@heynixie/conversation';
import { DEFAULT_OWNER_NAME, instructions } from '@heynixie/instructions';
import type { Clock, IDSource, WiredRead } from '@heynixie/kernel';
import { memory, readMemoryContext } from '@heynixie/memory';
import type { ProviderProfile } from '@heynixie/model-provider';
import type { ModelRole, RoleProfile } from '@heynixie/models';
import { notebook } from '@heynixie/notebook';
import { skills } from '@heynixie/skills';
import { TASKS_TIMER_TOPIC, TASK_SENDER } from '@heynixie/tasks';
import type { CarriedJob } from '@heynixie/tasks';
import { time } from '@heynixie/time';
import invariant from 'tiny-invariant';
import { buildCodeFeature } from '../code/build-code-feature.ts';
import type { NixieCodeRunner } from '../code/build-code-feature.ts';
import { MESSAGE_TYPES, OWNER_ONLY_SENDERS } from '../conversation/constants.ts';
import { buildNixieReminders } from '../reminders/build-nixie-reminders.ts';
import type { NixieActors } from '../start/pick-nixie-actors.ts';
import { buildNixieTasks } from '../tasks/build-nixie-tasks.ts';
import type { NixieTaskPrices } from '../tasks/build-nixie-tasks.ts';
import { pickTaskTools } from '../tasks/pick-task-tools.ts';
import { makeToolSurface } from '../tools/make-tool-surface.ts';
import { renderOutsideText } from '../tools/render/render-outside-text.ts';
import type { ToolSurfaceOptions } from '../tools/types.ts';
import { makeMessageWording } from './make-message-wording.ts';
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
  readonly actors: Pick<NixieActors, 'owner' | 'assistant'>;

  // What the capabilities table gives each kind of thread, in the order of its rows.
  readonly operationsFor: (kind: string) => readonly string[];

  // What the table would give a task with everything set up, so a job keeps a grant, such as code,
  // that a deployment can't use now.
  readonly grantableOperations: readonly string[];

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

  // Gets each step of every thread's running turn as the loop takes it, such as the conversation's
  // previews for the served live stream. Left out, nobody watches.
  readonly onUpdate?: WriteUpdate;
}

// v1's words under the conversation's prompt while the idle clock is on, so the model knows why a
// bare time reaches it.
const IDLE_WAKE_SENTENCE = 'The clock occasionally wakes you when nothing else has.';

// The assistant half of the standard distribution: the conversation and each task as threads that
// a model runs, their tools, and one scheduler for reminders and jobs.
export function buildNixieAssistant(options: NixieAssistantOptions) {
  const actors = options.actors;
  const ownerName = options.ownerName ?? DEFAULT_OWNER_NAME;
  const instructing = instructions();
  const idleWake = buildIdleWake(options);

  const renderConversation = () => {
    const system = instructing.renderSession({ owner: { name: ownerName }, places });

    return idleWake === undefined ? system : `${system}\n\n${IDLE_WAKE_SENTENCE}`;
  };

  const inbox = conversation({
    readSessionLabel: options.readSessionLabel,
    running: {
      system: () => Promise.resolve(renderConversation()),
      ...(idleWake === undefined ? {} : { idleWake }),
      messageTypes: MESSAGE_TYPES,
      ownerOnlySenders: OWNER_ONLY_SENDERS,
    },
  });

  let onTaskDue: ReturnType<typeof buildNixieTasks>['onDue'] | null = null;

  const reminding = buildNixieReminders({
    deliver: inbox.deliverFrom('reminders'),
    seesAll: (actor) => actor.id === actors.owner.id,
    handlers: {
      [TASKS_TIMER_TOPIC]: (tx, due) => {
        invariant(onTaskDue !== null, 'a job timer came due before tasks was built');

        return onTaskDue(tx, due);
      },
    },
  });

  const skilling = skills({
    assistantActorID: actors.assistant.id,
    renderOutsideText,
    conversationThreadID: CONVERSATION_THREAD_ID,
  });

  const places = pickWiredPlaces(options.operationsFor('conversation'));

  // The notebook is the assistant's, so it sees every note, private ones included.
  const keeping = notebook({ assistantActorID: actors.assistant.id });
  const telling = time({ zone: options.zone });

  const remembering = memory({
    isOwner: (actor) => actor.id === actors.owner.id,
  });

  const coding = buildCodeFeature({
    runner: options.codeRunner ?? undefined,
    deliver: inbox.deliverFrom('code'),
    clock: options.clock,
    homeThreadID: CONVERSATION_THREAD_ID,
  });

  const regularOperations = {
    ...keeping.operations,
    ...skilling.feature.operations,
    ...telling.operations,
    ...reminding.features[1].operations,
    ...coding.operations,
    ...remembering.operations,
  };

  // A run is offered only the tools it can use now.
  const grantableTools = pickTaskTools(options.grantableOperations, regularOperations);
  const usableTools = pickTaskTools(options.operationsFor('tasks'), regularOperations);

  const tasked = buildNixieTasks({
    deliver: inbox.deliverFrom(TASK_SENDER),
    taskTools: usableTools,
    grantableTools,
    system: (task) => instructing.renderTask({ owner: { name: ownerName }, task }),
    timers: reminding.timers,
    readZone: options.zone,
    readLastOwnerMessageAtMs: (wired) => inbox.readLastMessageAtMs(wired, actors.owner.id),
    prices: options.prices,
    ids: options.ids,
    ...(options.readCarriedJob === undefined ? {} : { readCarriedJob: options.readCarriedJob }),
  });

  onTaskDue = tasked.onDue;

  const source = options.model;

  const running = agent({
    harness: source?.makeProvider ?? refuseModel,
    ...(options.copies === undefined ? {} : { copies: options.copies }),
    context: [skilling.catalog, readMemoryContext],
    contextOperations: options.operationsFor('context'),
    zone: options.zone(),
    ownerName,
    ...(options.onUpdate === undefined ? {} : { onUpdate: options.onUpdate }),
    readModel: (wired, feature) => {
      if (source === null) {
        return Promise.resolve(null);
      }

      const role = feature === 'tasks' ? 'task' : 'conversation';

      return readRoleModel(wired, {
        readRole: (at) => source.readRole(at, role),
        sendFor: source.sendFor,
      });
    },
    surface: (shortIDs) => {
      const surface: ToolSurfaceOptions = {
        gate: skilling.gate,
        shortIDs,
        zone: options.zone,
        collectResultMarks: skilling.collectResultMarks,
      };

      return {
        tools: makeToolSurface(surface),
        wordMessage: makeMessageWording({ surface, ownerName: options.ownerName }),
      };
    },
  });

  return {
    agent: running,
    features: [
      inbox.feature,
      skilling.feature,
      keeping,
      remembering,
      instructing.feature,
      telling,
      ...reminding.features,
      coding,
      tasked.feature,
    ] as const,

    // The tools a task may hold, which an import checks each carried task against.
    taskToolNames: grantableTools.map((tool) => tool.name),

    // The same tools with the operation each runs, so an import can map a renamed v1 tool.
    taskTools: grantableTools.map((tool) => ({ name: tool.name, operation: tool.operation })),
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

// With no model every turn waits, so nothing asks for one.
function refuseModel(): ModelProvider {
  throw new Error('this host runs no model');
}
