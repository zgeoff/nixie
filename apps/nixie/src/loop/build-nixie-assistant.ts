import { agent } from '@heynixie/agent';
import type { AgentService, ContextSource } from '@heynixie/agent';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { FilesService } from '@heynixie/files';
import { DEFAULT_OWNER_NAME } from '@heynixie/instructions';
import type { Feature, WiredRead } from '@heynixie/kernel';
import { makeMemoryContext } from '@heynixie/memory';
import type { ProviderProfile } from '@heynixie/model-provider';
import { renderHeld } from '@heynixie/rules';
import type { createRules } from '@heynixie/rules';
import { sandboxes } from '@heynixie/sandboxes';
import { threads } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { NIXIE_VERSION } from '../nixie-version.ts';
import {
  CONTEXT_CALLER,
  CONVERSATION_FEATURE,
  TASKS_FEATURE,
  WAKE_LIMIT,
} from '../start/constants.ts';
import type { Actors } from '../start/types.ts';
import { buildNixieTasks } from '../tasks/build-nixie-tasks.ts';
import { pickTaskTools } from '../tasks/pick-task-tools.ts';
import type {
  NixieAssistantOptions,
  buildNixieAssistantFeatures,
} from './build-nixie-assistant-features.ts';
import { collectFeatureNames } from './collect-feature-names.ts';
import { makeStatusContext } from './make-status-context.ts';

// What the capabilities table gives the assistant, read as the assistant is built.
export interface NixieAssistantReach {
  // Each caller's operations and triggers, in the order of the table's rows.
  readonly forKind: (kind: string) => readonly string[];
  readonly isKindNamed: (kind: string) => boolean;

  // The tasks column with a code runner set: every tool a task may be given, so an imported task
  // keeps its choice whether or not a runner is set.
  readonly grantable: readonly string[];

  // The operations a task's tools run, as their features declare them, and the features installed
  // beside tasks, some of which bring tools of their own.
  readonly operations: Feature['operations'];
  readonly features: readonly Feature[];
}

export interface NixieAssistantParts {
  readonly assistant: ReturnType<typeof buildNixieAssistantFeatures>;
  readonly files: FilesService;
  readonly rules: Pick<ReturnType<typeof createRules>, 'readTaskProposal' | 'takeBackTask'>;
}

// The tasks, and the services that run every thread on a model with what the capabilities table gives
// its kind. The threads service delivers each late result.
export function buildNixieAssistant(
  actors: Actors,
  parts: NixieAssistantParts,
  reach: NixieAssistantReach,
  options: NixieAssistantOptions,
) {
  const built = parts.assistant;
  const ownerName = options.ownerName ?? DEFAULT_OWNER_NAME;
  const contextOperations = reach.forKind(CONTEXT_CALLER);
  const readCarriedTask = options.readCarriedTask;

  built.held.features = collectFeatureNames(reach.forKind(CONVERSATION_FEATURE));

  const threading = threads.create({
    actorID: actors.assistant.id,
    userID: actors.owner.id,
    operationsFor: (kind) => [...reach.forKind(kind), ...contextOperations],
    isKindNamed: reach.isKindNamed,
    wakeLimit: { times: WAKE_LIMIT, tells: CONVERSATION_THREAD_ID },
    isRecordSearchable: true,
    giveFiles: parts.files.give,
  });

  const listTools = () =>
    pickTaskTools({
      grantable: reach.grantable,
      usable: reach.forKind(TASKS_FEATURE),
      operations: { ...reach.operations, ...threading.owner.operations },
      features: reach.features,
    });

  const tasked = buildNixieTasks({
    listTools,
    renderSystem: (_wired, task) =>
      Promise.resolve(
        built.instructing.renderTask({
          owner: { name: ownerName },
          task: { name: task.name, brief: task.brief, restsBetweenRuns: task.isOngoing },
          hasPersona: task.context.persona,
        }),
      ),
    contextOperations,
    ownerName,
    prices: options.prices,
    wakeLimit: WAKE_LIMIT,
    rules: {
      readProposal: (wired, grant) =>
        parts.rules.readTaskProposal(wired, { ...grant, actorID: actors.assistant.id }),
      takeBack: parts.rules.takeBackTask,
    },
    ...(readCarriedTask === undefined
      ? {}
      : { readCarriedTaskID: () => readCarriedTask()?.taskID ?? null }),
  });

  const remember = makeMemoryContext({
    includesThread: () => true,
    includesStatus: (threadID) => threadID === CONVERSATION_THREAD_ID,
    zone: options.zone,
    nowMs: () => options.clock.now(),
  });

  const status = { zone: options.zone, nowMs: () => options.clock.now(), ownerName };

  const readContext = async (
    wired: WiredRead,
    feature: string,
    threadID: string,
  ): Promise<readonly ContextSource[]> => {
    if (feature !== TASKS_FEATURE) {
      return [
        makeStatusContext({ ...status, version: NIXIE_VERSION }),
        built.skilling.catalog,
        remember,
      ];
    }

    const context = await tasked.readTaskContext(wired, threadID);

    const opening = makeStatusContext({ ...status, version: null });

    return context.memory ? [opening, remember] : [opening];
  };

  const source = options.model;

  // With no model the service still owns the transcript and agent.thread, which install and import
  // need, and each turn waits for a model.
  const running: AgentService = agent.create<ProviderProfile>({
    harness: (profile, send, openGuest) => {
      invariant(source !== null, 'a request goes out only on a model that is set');

      return source.harness(profile, send, openGuest);
    },
    ...(source === null || source.guest === null
      ? {}
      : { guest: sandboxes.persistent(source.guest) }),
    readModel: async (wired, asked) => {
      if (source === null) {
        return { kind: 'model', provider: null, text: 'This nixie runs no model.' };
      }

      if (!source.readHost().isReady) {
        return { kind: 'sandbox-host' };
      }

      const role = asked.feature === TASKS_FEATURE ? 'task' : 'conversation';

      const read = await source.readModel(wired, { role, inTurn: asked.inTurn });

      invariant(read !== null, 'only small requests can have no model');

      if (read.kind === 'waiting') {
        return { kind: 'model', provider: read.provider, text: read.text };
      }

      if (role !== 'task' || read.isPriced) {
        return read;
      }

      const needsPrice = await tasked.needsPrice(wired, asked.threadID);

      return needsPrice
        ? {
            kind: 'model',
            provider: read.provider,
            text: "The task has a dollar limit, and nixie doesn't know what its model costs. Choose a model with a known price to let it go on.",
          }
        : read;
    },
    watchedThreadID: CONVERSATION_THREAD_ID,
    modelWakesOn: ['models.provider', 'models.settings', 'secrets.secret', 'rules.rule'],
    ...(source === null ? {} : { onRequestPriced: source.noteRequestEnded }),
    readContext,
    contextOperations,
    words: built.words,
    newFence: options.newFence,
    ownerName,
    ...(options.onUpdate === undefined ? {} : { onUpdate: options.onUpdate }),
    buildSurface: (host) =>
      built.buildSurface(host, {
        readTriggers: threading.readTriggers,
        readTaskName: tasked.readTaskName,
        wordRuling: renderHeld,
      }),
    appVersion: NIXIE_VERSION,
    outage: options.outage,
  });

  built.held.agent = running;

  const tools = listTools();

  return {
    tasks: tasked.feature,
    readTaskGrant: tasked.readTaskGrant,
    threads: threading,
    agent: running,
    outbox: threading.outbox,

    // Opens the conversation's thread when nothing has yet.
    openConversation: built.chatting.open,

    // The tools a task may hold, which an import checks each carried task against.
    taskToolNames: tools.map((tool) => tool.name),

    // The same tools with the operation each runs, so an import can map a renamed v1 tool.
    taskTools: tools.map((tool) => ({ name: tool.name, operation: tool.operation })),
  };
}
