import { createModelWords, formatClockText, renderOutsideText } from '@heynixie/agent';
import type {
  AgentService,
  AgentSurface,
  Harness,
  Outage,
  SurfaceHost,
  WriteUpdate,
} from '@heynixie/agent';
import { CONVERSATION_THREAD_ID, createConversation } from '@heynixie/conversation';
import { SESSION_SUBJECT_TYPE } from '@heynixie/devices';
import type { FilesService } from '@heynixie/files';
import { DEFAULT_OWNER_NAME, instructions } from '@heynixie/instructions';
import type { Clock, HealthCheck, Log, SubjectRef, WiredRead } from '@heynixie/kernel';
import { memory } from '@heynixie/memory';
import type { ProviderProfile } from '@heynixie/model-provider';
import type { createModels } from '@heynixie/models';
import { createReminders } from '@heynixie/reminders';
import type { PersistentKind, SandboxHost } from '@heynixie/sandboxes';
import { skills } from '@heynixie/skills';
import type { ThreadsService } from '@heynixie/threads';
import { createTime } from '@heynixie/time';
import { createToolSurface } from '@heynixie/tool-surface';
import type { ReadTriggers, ToolSurfaceOptions } from '@heynixie/tool-surface';
import invariant from 'tiny-invariant';
import { buildCodeFeature } from '../code/build-code-feature.ts';
import type { CodeWiring, NixieCodeRunner } from '../code/build-code-feature.ts';
import { buildNixieNotebook } from '../notebook/build-nixie-notebook.ts';
import type { Actors } from '../start/types.ts';
import type { NixieTaskPrices } from '../tasks/build-nixie-tasks.ts';
import { IDLE_WAKE_SENTENCE, STARTS_LOADED } from './constants.ts';
import { SESSION_PARTS } from './session-parts.ts';
import { TOOL_WORDING } from './tool-wording.ts';

// Where each request's model comes from, and how the request goes out.
interface NixieModelSource extends Pick<
  ReturnType<typeof createModels<ProviderProfile>>,
  'readModel' | 'noteRequestEnded'
> {
  readonly harness: Harness<ProviderProfile>;

  // The kind of sandbox the harness sends from, or null for a harness that opens none.
  readonly guest: PersistentKind | null;

  // How the host of that sandbox is. While it isn't ready, each turn waits for it.
  readonly readHost: () => SandboxHost;
}

// Where the user is now, as the threads service reads it.
export type ZoneReads = Pick<ThreadsService, 'readZone' | 'readZoneSource'>;

// What a one-time import carries over into the task it creates next.
export interface CarriedTask {
  // The time its wait counts from, so a time the import was running through still comes once.
  readonly afterMs: number;

  // The ID it takes, or null to make one.
  readonly taskID: string | null;
}

export interface NixieAssistantOptions {
  // The IANA zone for a time nothing else places, while no message of the user's says where they are.
  readonly homeZone: string;

  // The owner's configured name, or null when none is set.
  readonly ownerName: string | null;

  // null leaves each turn waiting for a model, for install, import and a host with none. The
  // transcript stays readable.
  readonly model: NixieModelSource | null;

  // The models feature's prices, which meter each task's dollar limit.
  readonly prices: NixieTaskPrices;

  // The name of the device that a session signed in on, or null for a session nixie does not know.
  readonly readDeviceName: (wired: WiredRead, sessionID: string) => Promise<string | null>;

  // What a one-time import carries over into each task it creates. A running start leaves it out.
  readonly readCarriedTask?: () => CarriedTask | null;

  // How long the conversation idles before the clock wakes it, as v1's conversation.wake_after. null
  // keeps the clock off.
  readonly wakeAfterMs: number | null;

  // Where the model's code runs. null refuses every code run, and says nixie has no code image.
  readonly codeRunner: NixieCodeRunner | null;

  // The clock the code feature stamps its records with.
  readonly clock: Clock;

  // Fresh random characters, which close a block of text from outside nixie.
  readonly newFence: () => string;

  // The time nixie was off before this start, or null when it was not off for long.
  readonly outage: Outage | null;

  // Gets each step of every thread's running turn as the loop takes it, such as the conversation's
  // previews for the served live stream. Left out, nobody watches.
  readonly onUpdate?: WriteUpdate;
}

// What is built after these features: the agent that words a message for the user, and the features
// that the conversation reaches, which the capabilities table names once these are built.
interface HeldAssistant {
  agent: Pick<AgentService, 'wordForUser' | 'healthCheck'> | null;
  features: readonly string[];
}

// What the tools read of the features and services built after these.
interface SurfaceReads {
  readonly readTriggers: ReadTriggers;

  // The name of the task that a thread works for, or null for any other thread.
  readonly readTaskName: (wired: WiredRead, threadID: string) => Promise<string | null>;
  readonly wordRuling: NonNullable<ToolSurfaceOptions['wordRuling']>;
}

// The assistant's features that the capabilities table types against: the conversation, skills,
// the notebook, memory, the instructions, time, reminders and code. The tasks feature and the
// services that run threads read the table, so they come after it.
export function buildNixieAssistantFeatures(
  actors: Actors,
  options: Pick<
    NixieAssistantOptions,
    | 'codeRunner'
    | 'clock'
    | 'newFence'
    | 'ownerName'
    | 'wakeAfterMs'
    | 'readCarriedTask'
    | 'readDeviceName'
  > & {
    readonly files: FilesService;
    readonly zones: ZoneReads;
    readonly log: Log;

    // Gets each code run that broke partway.
    readonly onCodeFailure: CodeWiring['onFailure'];
  },
) {
  const held: HeldAssistant = { agent: null, features: [] };
  const ownerName = options.ownerName ?? DEFAULT_OWNER_NAME;
  const owner = { name: ownerName };
  const readZone = options.zones.readZone;
  const words = createModelWords({ readZone, files: options.files.readThreadFile });
  const wakeAfterMs = options.wakeAfterMs;
  const instructing = instructions(SESSION_PARTS);

  const skilling = skills({
    assistantActorID: actors.assistant.id,
    renderOutsideText: (text) => renderOutsideText(text, options.newFence()),
    conversationThreadID: CONVERSATION_THREAD_ID,
  });

  const readCarriedTask = options.readCarriedTask;

  const carrying =
    readCarriedTask === undefined
      ? {}
      : { readCarriedAfterMs: () => readCarriedTask()?.afterMs ?? null };

  const chatting = createConversation({
    renderSystem: () => {
      const system = instructing.renderSession({ owner, features: held.features });
      const whole = wakeAfterMs === null ? system : `${system}\n\n${IDLE_WAKE_SENTENCE}`;

      return Promise.resolve(whole);
    },
    ownerName,
    readZone,
    ...carrying,
    wordForUser: (wired, message) => {
      invariant(held.agent !== null, 'the assistant was used before its service was built');

      return held.agent.wordForUser(wired, message, CONVERSATION_THREAD_ID);
    },
    readDeviceName: (wired, cause) => readCauseDevice(options.readDeviceName, wired, cause),
    ...(wakeAfterMs === null
      ? {}
      : {
          idleWake: {
            afterMs: wakeAfterMs,
            renderText: formatClockText,
          },
        }),
  });

  const reminding = createReminders({
    threadID: CONVERSATION_THREAD_ID,
    readZone,
    seesAll: (actor) => actor.id === actors.owner.id,
  });

  const keeping = buildNixieNotebook({ assistantActorID: actors.assistant.id });

  const telling = createTime({
    readZone,
    readZoneSource: options.zones.readZoneSource,
    ...carrying,
  });

  const remembering = memory({
    isOwner: (actor) => actor.id === actors.owner.id,
  });

  const coding = buildCodeFeature({
    runner: options.codeRunner ?? undefined,
    threadID: CONVERSATION_THREAD_ID,
    clock: options.clock,
    onFailure: options.onCodeFailure,
  });

  // What a thread reads and does through: its tools, with each trigger the thread may wait for, and
  // each message in words.
  const buildSurface = (host: SurfaceHost, reads: SurfaceReads): AgentSurface =>
    createToolSurface(host, {
      gate: skilling.gate,
      startsLoaded: STARTS_LOADED,
      tools: TOOL_WORDING,
      threadNames: async (wired, threadID) => {
        if (threadID === CONVERSATION_THREAD_ID) {
          return { other: 'the conversation' };
        }

        const taskName = await reads.readTaskName(wired, threadID);

        if (taskName !== null) {
          return { other: `"${taskName}"` };
        }

        const shortID = await host.shortIDs.readShortID(
          { type: 'threads.thread', id: threadID },
          wired,
        );

        return { other: shortID ?? threadID };
      },
      wordRuling: reads.wordRuling,
      ownerName,
      triggers: reads.readTriggers,
      listShownItems: skilling.listShownItems,
      log: options.log,
    });

  const turnsCheck: HealthCheck = {
    part: 'turns',
    weight: 'advice',
    check: (signal) => {
      invariant(held.agent !== null, 'the assistant was used before its service was built');

      return held.agent.healthCheck.check(signal);
    },
  };

  return {
    held,
    turnsCheck,
    chatting,
    instructing,
    skilling,
    reminding,
    words,
    buildSurface,
    features: [
      chatting.feature,
      skilling.feature,
      keeping,
      remembering,
      instructing.feature,
      telling.feature,
      reminding.feature,
      coding,
    ] as const,
  };
}

// The device the owner writes from: the one their session signed in on.
function readCauseDevice(
  readDeviceName: NixieAssistantOptions['readDeviceName'],
  wired: WiredRead,
  cause: readonly SubjectRef[],
): Promise<string | null> {
  const session = cause.find((subject) => subject.type === SESSION_SUBJECT_TYPE);

  return session === undefined ? Promise.resolve(null) : readDeviceName(wired, session.id);
}
