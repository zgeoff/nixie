import type {
  CopyLimits,
  Harness,
  IdleWake,
  ModelProvider,
  ToolHolder,
  ToolSurfaceFor,
  WriteUpdate,
} from '@heynixie/agent';
import { agent, formatClockText } from '@heynixie/agent';
import { CONVERSATION_THREAD_ID, conversation } from '@heynixie/conversation';
import type { ConversationOptions } from '@heynixie/conversation';
import { DEFAULT_OWNER_NAME, instructions } from '@heynixie/instructions';
import type { Clock, IDSource, WiredRead } from '@heynixie/kernel';
import { memory, readMemoryContext } from '@heynixie/memory';
import type { ProviderProfile } from '@heynixie/model-provider';
import type { AskedModel, ModelRole, RoleModel } from '@heynixie/models';
import { notebook } from '@heynixie/notebook';
import { skills } from '@heynixie/skills';
import type { CarriedJob } from '@heynixie/tasks';
import { time } from '@heynixie/time';
import { buildCodeFeature } from '../code/build-code-feature.ts';
import type { NixieCodeRunner } from '../code/build-code-feature.ts';
import { buildNixieReminders } from '../reminders/build-nixie-reminders.ts';
import { RESULTS_KEPT_MS } from '../start/constants.ts';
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

// Where each request's model comes from: what the role runs on in the models feature, and a provider
// built for that profile.
interface NixieModelSource {
  readonly readRole: (
    wired: WiredRead,
    role: ModelRole,
    asked: AskedModel | null,
  ) => Promise<RoleModel<ProviderProfile>>;
  readonly makeProvider: Harness<ProviderProfile>;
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

  // Adds to the regular tools, such as the one that runs scripts.
  readonly wrapTools?: (
    tools: ToolSurfaceFor<ToolHolder>,
    surface: ToolSurfaceOptions,
  ) => ToolSurfaceFor<ToolHolder>;

  // Gets each step of every thread's running turn as the loop takes it, such as the conversation's
  // previews for the served live stream. Left out, nobody watches.
  readonly onUpdate?: WriteUpdate;
}

// v1's words under the conversation's prompt while the idle clock is on, so the model knows why a
// bare time reaches it.
const IDLE_WAKE_SENTENCE = 'The clock occasionally wakes you when nothing else has.';

// The assistant half of the standard distribution: the conversation and each task as threads that
// a model runs, and their tools.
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
    system: () => Promise.resolve(renderConversation()),
    ...(idleWake === undefined ? {} : { idleWake }),
  });

  const reminding = buildNixieReminders({
    homeThreadID: CONVERSATION_THREAD_ID,
    seesAll: (actor) => actor.id === actors.owner.id,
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
    clock: options.clock,
    homeThreadID: CONVERSATION_THREAD_ID,
  });

  const regularOperations = {
    ...keeping.operations,
    ...skilling.feature.operations,
    ...telling.operations,
    ...reminding.features[0].operations,
    ...coding.operations,
    ...remembering.operations,
  };

  // A run is offered only the tools it can use now.
  const grantableTools = pickTaskTools(options.grantableOperations, regularOperations);
  const usableTools = pickTaskTools(options.operationsFor('tasks'), regularOperations);

  const tasked = buildNixieTasks({
    homeThreadID: CONVERSATION_THREAD_ID,
    taskTools: usableTools,
    grantableTools,
    system: (task) => instructing.renderTask({ owner: { name: ownerName }, task }),
    readZone: options.zone,
    readLastOwnerMessageAtMs: inbox.readLastUserMessageAtMs,
    prices: options.prices,
    ids: options.ids,
    ...(options.readCarriedJob === undefined ? {} : { readCarriedJob: options.readCarriedJob }),
  });

  const source = options.model;

  const running = agent({
    harness: source?.makeProvider ?? refuseModel,
    ...(options.copies === undefined ? {} : { copies: options.copies }),
    context: async (wired, feature, threadID) => {
      if (feature !== 'tasks') {
        return [skilling.catalog, readMemoryContext];
      }

      const choices = await tasked.readChoices(wired, threadID);

      return choices.memory === 'none' ? [] : [readMemoryContext];
    },
    contextOperations: options.operationsFor('context'),
    resultsKeptMs: RESULTS_KEPT_MS,
    zone: options.zone(),
    ownerName,
    ...(options.onUpdate === undefined ? {} : { onUpdate: options.onUpdate }),
    readModel: async (wired, feature, threadID) => {
      if (source === null) {
        return null;
      }

      if (feature !== 'tasks') {
        return readRoleModel(wired, (at) => source.readRole(at, 'conversation', null));
      }

      const choices = await tasked.readChoices(wired, threadID);

      return readRoleModel(wired, (at) => source.readRole(at, 'task', choices.model));
    },
    surface: (shortIDs) => {
      const surface: ToolSurfaceOptions = {
        gate: skilling.gate,
        shortIDs,
        zone: options.zone,
        collectResultMarks: skilling.collectResultMarks,
      };

      return {
        tools: options.wrapTools?.(makeToolSurface(surface), surface) ?? makeToolSurface(surface),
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
