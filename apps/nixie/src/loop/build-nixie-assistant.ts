import { formatClockText, pollingLoop, toThreadRef } from '@heynixie/agent';
import type { Thread } from '@heynixie/agent';
import { CONVERSATION_THREAD_ID, MESSAGE_SUBJECT_TYPE } from '@heynixie/conversation';
import type { ThreadOptions, conversation } from '@heynixie/conversation';
import { DEFAULT_OWNER_NAME } from '@heynixie/instructions';
import type { UntypedCapability } from '@heynixie/kernel';
import { makeMemoryContext } from '@heynixie/memory';
import type { ModelRole } from '@heynixie/models';
import { TASK_SENDER } from '@heynixie/tasks';
import { buildNixieConversation } from '../conversation/build-nixie-conversation.ts';
import type { Actors } from '../start/types.ts';
import { buildNixieTasks } from '../tasks/build-nixie-tasks.ts';
import { pickTaskTools } from '../tasks/pick-task-tools.ts';
import { fillOwnerName } from '../tools/fill-owner-name.ts';
import { makeToolSurface } from '../tools/make-tool-surface.ts';
import type {
  NixieAssistantOptions,
  buildNixieAssistantFeatures,
} from './build-nixie-assistant-features.ts';
import { collectFeatureNames } from './collect-feature-names.ts';
import { NOTICE_SENDER } from './constants.ts';
import { makeBoundCapability } from './make-bound-capability.ts';
import { makeNoticeOutbox } from './make-notice-outbox.ts';
import { readRoleModel } from './read-role-model.ts';

// What the capabilities table gives the assistant, read as the assistant is built.
export interface NixieAssistantReach {
  // Each caller's operations, in the order of the table's rows.
  readonly forKind: (kind: string) => readonly string[];

  // The tasks column with a code runner set: every tool a job may be granted, so an imported or
  // scheduled job keeps its grant whether or not a runner is set.
  readonly grantable: readonly string[];
}

// The subject types whose commits give the conversation work: its messages, and a resume or a
// let-through, which records its change on a hold.
const CONVERSATION_WAKES = [MESSAGE_SUBJECT_TYPE, 'kernel.hold'];

// The conversation and each task as the agent service's threads, with the tools the capabilities
// table gives them, and the outbox for late results. The capabilities and the short IDs come from
// the agent service's context once the host has started.
export function buildNixieAssistant(
  actors: Actors,
  built: ReturnType<typeof buildNixieAssistantFeatures>,
  reach: NixieAssistantReach,
  options: NixieAssistantOptions,
) {
  const held = built.held;
  const inbox = built.inbox;
  const ownerName = options.ownerName ?? DEFAULT_OWNER_NAME;
  const conversationReach = reach.forKind('conversation');

  // The conversation's capability, made on its first use, once every service has started.
  const capability = makeBoundCapability(() => {
    if (held.context === null) {
      return null;
    }

    held.capability ??= held.context.capability(actors.assistant.id, conversationReach, [
      toThreadRef(CONVERSATION_THREAD_ID),
    ]);

    return held.capability;
  });

  const features = collectFeatureNames(conversationReach);

  const regularOperations = {
    ...built.keeping.operations,
    ...built.skilling.feature.operations,
    ...built.telling.operations,
    ...built.reminding.feature.operations,
    ...built.coding.operations,
    ...built.remembering.operations,
  };

  // A run is offered only the tools it can use now.
  const grantableTools = pickTaskTools(reach.grantable, regularOperations);
  const usableTools = pickTaskTools(reach.forKind('tasks'), regularOperations);

  const tasked = buildNixieTasks({
    deliver: inbox.deliverFrom(TASK_SENDER),
    taskTools: usableTools,
    grantableTools,
    system: (task) => built.instructing.renderTask({ owner: { name: ownerName }, task }),
    readZone: options.zone,
    readLastOwnerMessageAtMs: (wired) => inbox.readLastMessageAtMs(wired, actors.owner.id),
    prices: options.prices,
    ids: options.ids,
    ...(options.readCarriedJob === undefined ? {} : { readCarriedJob: options.readCarriedJob }),
  });

  const thread = buildAssistantThread(
    inbox,
    capability,
    { ...options, readFile: built.readMessageFile },
    () => built.instructing.renderSession({ owner: { name: ownerName }, features }),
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
    readContext: () => [built.skilling.catalog, makeMemoryContext({ includesThread: () => true })],
    contextOperations: reach.forKind('context'),
    zone: options.zone(),
    ownerName,
    ...(options.onUpdate === undefined ? {} : { onUpdate: options.onUpdate }),
    buildSurface: (shortIDs) => (forThread) => {
      const surface = makeToolSurface({ ...built.surfaceOptions, shortIDs })(forThread);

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
    surface: built.surfaceOptions,
    ownerName: options.ownerName,
    clock: options.clock,
  });

  return {
    tasks: tasked.feature,
    agent,
    outbox,
    runtime: agent.runtime,

    // Readable once the host has started, which is before any action meets the policy.
    readShortID: built.surfaceOptions.shortIDs.readShortID,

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
  options: NixieAssistantOptions & Required<Pick<ThreadOptions, 'readFile'>>,
  renderSystem: () => string,
): Thread {
  const wakeAfterMs = options.wakeAfterMs;

  const built = buildNixieConversation(inbox, capability, {
    canEndSilently: wakeAfterMs !== null,
    readFile: options.readFile,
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
