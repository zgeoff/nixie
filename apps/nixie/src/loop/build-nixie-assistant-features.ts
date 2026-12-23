import type {
  AgentSurface,
  ChosenModel,
  Harness,
  Outage,
  SurfaceHost,
  ToolSurfaceFor,
  WriteUpdate,
} from '@heynixie/agent';
import { formatClockText } from '@heynixie/agent';
import { CONVERSATION_THREAD_ID, createConversation } from '@heynixie/conversation';
import { SESSION_SUBJECT_TYPE } from '@heynixie/devices';
import type { FilesService } from '@heynixie/files';
import { DEFAULT_OWNER_NAME, instructions } from '@heynixie/instructions';
import type { Clock, Log, Reach, SubjectRef, WiredRead } from '@heynixie/kernel';
import { memory } from '@heynixie/memory';
import type { ProviderProfile } from '@heynixie/model-provider';
import type { ModelRole, RoleProfile } from '@heynixie/models';
import { createReminders } from '@heynixie/reminders';
import type { PersistentKind, SandboxHost } from '@heynixie/sandboxes';
import { skills } from '@heynixie/skills';
import { createTime } from '@heynixie/time';
import invariant from 'tiny-invariant';
import { buildCodeFeature } from '../code/build-code-feature.ts';
import type { CodeWiring, NixieCodeRunner } from '../code/build-code-feature.ts';
import { buildNixieNotebook } from '../notebook/build-nixie-notebook.ts';
import type { Actors } from '../start/types.ts';
import type { NixieTaskPrices } from '../tasks/build-nixie-tasks.ts';
import { fillOwnerName } from '../tools/fill-owner-name.ts';
import { makeToolSurface } from '../tools/make-tool-surface.ts';
import { makeMessageWording } from '../tools/messages/make-message-wording.ts';
import { makeUserWording } from '../tools/messages/make-user-wording.ts';
import { renderOutsideText } from '../tools/render/render-outside-text.ts';
import type { ToolSurfaceOptions, TriggerListing } from '../tools/types.ts';
import { IDLE_WAKE_SENTENCE } from './constants.ts';
import { SESSION_PARTS } from './session-parts.ts';

// Where each request's model comes from: the role's effective profile in the models feature, and
// how a request on that profile goes out.
interface NixieModelSource {
  readonly readRole: (wired: WiredRead, role: ModelRole) => Promise<RoleProfile<ProviderProfile>>;
  readonly send: ChosenModel<ProviderProfile>['send'];
  readonly pickReach: (profile: ProviderProfile) => Reach;
  readonly harness: Harness<ProviderProfile>;

  // The kind of sandbox the harness sends from, or null for a harness that opens none.
  readonly guest: PersistentKind | null;

  // How the host of that sandbox is. While it isn't ready, each turn waits for it.
  readonly readHost: () => SandboxHost;
}

// What a one-time import carries over into the task it creates next.
export interface CarriedTask {
  // The time its wait counts from, so a time the import was running through still comes once.
  readonly afterMs: number;

  // The ID it takes, or null to make one.
  readonly taskID: string | null;
}

export interface NixieAssistantOptions {
  // The owner's IANA zone, read on each use.
  readonly zone: () => string;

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

  // The time nixie was off before this start, or null when it was not off for long.
  readonly outage: Outage | null;

  // Gets each step of every thread's running turn as the loop takes it, such as the conversation's
  // previews for the served live stream. Left out, nobody watches.
  readonly onUpdate?: WriteUpdate;
}

// What the start fills in: the host the words and the tools read, and the features the conversation
// reaches, which the capabilities table names once these are built.
interface HeldAssistant {
  host: SurfaceHost | null;
  features: readonly string[];
}

// The assistant's features that the capabilities table types against: the conversation, skills,
// the notebook, memory, the instructions, time, reminders and code. The tasks feature and the
// services that run threads read the table, so they come after it.
export function buildNixieAssistantFeatures(
  actors: Actors,
  options: Pick<
    NixieAssistantOptions,
    | 'zone'
    | 'codeRunner'
    | 'clock'
    | 'ownerName'
    | 'wakeAfterMs'
    | 'readCarriedTask'
    | 'readDeviceName'
  > & {
    readonly files: FilesService;

    readonly log: Log;

    // Gets each code run that broke partway.
    readonly onCodeFailure: CodeWiring['onFailure'];
  },
) {
  const held: HeldAssistant = { host: null, features: [] };
  const ownerName = options.ownerName ?? DEFAULT_OWNER_NAME;
  const owner = { name: ownerName };

  const getHost = (): SurfaceHost => {
    invariant(held.host !== null, 'the assistant was used before its service started');

    return held.host;
  };

  const readZone = () => Promise.resolve(options.zone());
  const threadFiles = options.files.readThreadFile;
  const wakeAfterMs = options.wakeAfterMs;
  const instructing = instructions(SESSION_PARTS);

  const skilling = skills({
    assistantActorID: actors.assistant.id,
    renderOutsideText,
    conversationThreadID: CONVERSATION_THREAD_ID,
  });

  const surfaceOptions: ToolSurfaceOptions = {
    gate: skilling.gate,
    shortIDs: {
      readShortID: (subject, wired) => getHost().shortIDs.readShortID(subject, wired),
      resolve: (shortID, wired) => getHost().shortIDs.resolve(shortID, wired),
    },
    zone: options.zone,
    collectResultMarks: skilling.collectResultMarks,
    readFile: async (threadID, fileID, wired) => {
      const info = await threadFiles.readInfo(threadID, fileID, wired);

      // A damaged file shows by its ID alone, as one that the thread may not open.
      return info === null || 'kind' in info ? null : info;
    },
    report: (failure) => {
      options.log('assistant.words_failed', { ...failure }, 'warn');
    },
  };

  const wording = { surface: surfaceOptions, ownerName, nowMs: () => options.clock.now() };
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
    wordForUser: makeUserWording({
      ...wording,
      threadID: CONVERSATION_THREAD_ID,
      findOperation: (operation) => getHost().findOperation(operation),
    }),
    readDeviceName: (wired, cause) => readCauseDevice(options.readDeviceName, wired, cause),
    ...(wakeAfterMs === null
      ? {}
      : {
          idleWake: {
            afterMs: wakeAfterMs,
            renderText: (nowMs: number) => formatClockText(nowMs, options.zone()),
          },
        }),
  });

  const reminding = createReminders({
    threadID: CONVERSATION_THREAD_ID,
    readZone,
    seesAll: (actor) => actor.id === actors.owner.id,
  });

  const keeping = buildNixieNotebook({ assistantActorID: actors.assistant.id });
  const telling = createTime({ readZone, ...carrying });

  const remembering = memory({
    isOwner: (actor) => actor.id === actors.owner.id,
  });

  const coding = buildCodeFeature({
    runner: options.codeRunner ?? undefined,
    threadID: CONVERSATION_THREAD_ID,
    clock: options.clock,
    onFailure: options.onCodeFailure,
  });

  // What a thread reads and does through: the regular tools, with each trigger the thread may wait
  // for, and each message in words.
  const buildSurface = (
    host: SurfaceHost,
    readTriggers: (wired: WiredRead, threadID: string) => Promise<readonly TriggerListing[]>,
  ): AgentSurface => {
    held.host = host;

    return {
      readTools: async (wired, threadID) => {
        const triggers = await readTriggers(wired, threadID);

        return makeNamedSurface({ ...surfaceOptions, triggers: () => triggers }, ownerName);
      },
      wordMessage: makeMessageWording(wording),
    };
  };

  return {
    held,
    chatting,
    instructing,
    skilling,
    reminding,
    surfaceOptions,
    buildSurface,
    features: [
      chatting.feature,
      skilling.feature,
      keeping,
      remembering,
      instructing.feature,
      telling,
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

// The regular tools, whose words name the owner as configured.
function makeNamedSurface(options: ToolSurfaceOptions, ownerName: string): ToolSurfaceFor {
  const makeSurface = makeToolSurface(options);

  return (holder) => {
    const surface = makeSurface(holder);

    return {
      specs: async (wired) => {
        const specs = await surface.specs(wired);

        return fillOwnerName(specs, ownerName);
      },
      use: surface.use,
    };
  };
}
