import {
  COMPACTION_PROMPT,
  agent,
  createModelWords,
  formatClockText,
  makeFenceSource,
  renderOutsideText,
  toSentenceStart,
} from '@heynixie/agent';
import type {
  AgentOptions,
  AgentService,
  AgentSurface,
  PricedRequest,
  SummaryTarget,
} from '@heynixie/agent';
import { CONVERSATION_THREAD_ID, createConversation } from '@heynixie/conversation';
import type { CreateConversationOptions } from '@heynixie/conversation';
import { SESSION_SUBJECT_TYPE } from '@heynixie/devices';
import type { FilesService } from '@heynixie/files';
import { DEFAULT_OWNER_NAME, collectFeatureNames, instructions } from '@heynixie/instructions';
import type {
  Actor,
  Feature,
  KernelPorts,
  Log,
  SubjectRef,
  WiredRead,
  WiredTx,
} from '@heynixie/kernel';
import { listShownItems as listShownMemory } from '@heynixie/memory';
import type { ProviderProfile } from '@heynixie/model-provider';
import type { createModels } from '@heynixie/models';
import { createReminders } from '@heynixie/reminders';
import { renderHeld } from '@heynixie/rules';
import type { createRules } from '@heynixie/rules';
import { sandboxes } from '@heynixie/sandboxes';
import type { SandboxHost } from '@heynixie/sandboxes';
import { createExecuteSurface } from '@heynixie/script-surface';
import type { SecretsService } from '@heynixie/secrets';
import { skills } from '@heynixie/skills';
import type { ThreadSkills } from '@heynixie/skills';
import { pickTaskTools, pickToolName } from '@heynixie/tasks';
import { threads } from '@heynixie/threads';
import { createTime } from '@heynixie/time';
import { buildCodeFeature } from '../code/build-code-feature.ts';
import type { CodeWiring } from '../code/build-code-feature.ts';
import { buildNixieMemory } from '../memory/build-nixie-memory.ts';
import { buildNixieMoments } from '../moments/build-nixie-moments.ts';
import { NIXIE_VERSION } from '../nixie-version.ts';
import { buildNixieNotebook } from '../notebook/build-nixie-notebook.ts';
import { makeDescribeRecord } from '../records/make-describe-record.ts';
import {
  CONTEXT_CALLER,
  CONVERSATION_FEATURE,
  NIXIE_TRIGGERS,
  TASKS_FEATURE,
  WAKE_LIMIT,
} from '../start/constants.ts';
import type { Actors, NixieParts } from '../start/types.ts';
import { buildNixieTasks } from '../tasks/build-nixie-tasks.ts';
import { buildHostReads } from './build-host-reads.ts';
import { buildNixieWorkingLine } from './build-nixie-working-line.ts';
import { IDLE_WAKE_SENTENCE, STARTS_LOADED } from './constants.ts';
import type { NixieExecute } from './list-nixie-surfaces.ts';
import { logPromptsWithoutSafety } from './log-prompts-without-safety.ts';
import { makeContextReader } from './make-context-reader.ts';
import { makeThreadNames } from './make-thread-names.ts';
import { SESSION_PARTS } from './session-parts.ts';
import { TOOL_WORDING } from './tool-wording.ts';

// What the capabilities table gives each caller, read at each use, because the table is made over the
// features.
export interface NixieReach {
  // Each caller's operations and triggers, in the order of the table's rows.
  readonly forKind: (kind: string) => readonly string[];
  readonly isKindNamed: (kind: string) => boolean;

  // The tasks column with a code runner and scripts: every tool a task may be given, so an imported
  // task keeps its choice whether or not they are set.
  readonly listGrantable: () => readonly string[];

  // Every feature installed, some of which bring tools of their own.
  readonly listFeatures: () => readonly Feature[];
}

export interface NixieAssistantNeeds {
  readonly files: FilesService;
  readonly secretsService: Pick<SecretsService, 'scrubText' | 'scanText'>;
  readonly ruling: Pick<ReturnType<typeof createRules>, 'offerTaskRules' | 'takeBackTask'>;
  readonly modelChoice: ReturnType<typeof createModels<ProviderProfile>>;

  // Hears what each model request used as it ends.
  readonly onRequestPriced: (wired: WiredTx, end: PricedRequest) => Promise<void>;

  // Hears of each transcript that a thread opens, with the one that ended.
  readonly onTranscriptOpened: NonNullable<AgentOptions<ProviderProfile>['onTranscriptOpened']>;

  // The name of the device that a session signed in on, or null for a session nixie does not know.
  readonly readDeviceName: (wired: WiredRead, sessionID: string) => Promise<string | null>;

  // Each card that waits for the user.
  readonly readWaitingQuestions: KernelPorts['readWaitingQuestions'];

  // What an action works for, and whether it ended.
  readonly readActionWork: CreateConversationOptions['readActionWork'];

  // How the host of the model's sandbox is. While it isn't ready, each turn waits for it.
  readonly readSandboxHost: () => SandboxHost;
  readonly log: Log;

  // Gets each code run that broke partway.
  readonly onCodeFailure: CodeWiring['onFailure'];

  // The surfaces that every model of nixie gets.
  readonly listSurfaces: (execute: NixieExecute) => readonly AgentSurface[];
  readonly reach: NixieReach;
}

interface StartedHost {
  readonly readPorts: <T>(work: (wired: WiredRead) => Promise<T>) => Promise<T>;
  readonly writePorts: <T>(work: (wired: WiredTx) => Promise<T>) => Promise<T>;
}

// The conversation, the tasks and what both work with, and the services that run every thread on a
// model with what the capabilities table gives its kind.
export function buildNixieAssistant(actors: Actors, parts: NixieParts, needs: NixieAssistantNeeds) {
  const reach = needs.reach;
  const ownerName = parts.ownerName ?? DEFAULT_OWNER_NAME;
  const owner = { name: ownerName };
  const wakeAfterMs = parts.wakeAfterMs ?? null;
  const newFence = makeFenceSource(() => parts.ids.uuid());
  const isOwner = (actor: Pick<Actor, 'id'>) => actor.id === actors.owner.id;
  const listContextOperations = () => reach.forKind(CONTEXT_CALLER);
  const readCarriedTask = parts.readCarriedTask;

  const carrying =
    readCarriedTask === undefined
      ? {}
      : { readCarriedAfterMs: () => readCarriedTask()?.afterMs ?? null };

  // It delivers each late result.
  const threading = threads.create({
    actorID: actors.assistant.id,
    userID: actors.owner.id,
    operationsFor: (kind) => [...reach.forKind(kind), ...listContextOperations()],
    isKindNamed: reach.isKindNamed,
    wakeLimit: { times: WAKE_LIMIT, tells: CONVERSATION_THREAD_ID },
    isRecordSearchable: true,
    giveFiles: needs.files.give,
    homeZone: parts.homeZone,
    wordRecent: (wired, recent, threadID): Promise<string | null> =>
      running.wordMessage(wired, recent, threadID),
  });

  const readZone = threading.readZone;
  const words = createModelWords({ readZone, files: needs.files.readThreadFile });

  const instructing = instructions({
    ...SESSION_PARTS,
    isOwner,
    onSafetyMissing: (prompts) => {
      logPromptsWithoutSafety(needs.log, prompts);
    },
    prompts: { compaction: COMPACTION_PROMPT },
  });

  const renderCompaction = (_wired: WiredRead, summary: SummaryTarget): Promise<string> =>
    Promise.resolve(
      instructing.render('compaction', {
        'owner.name': ownerName,
        'owner.nameAtSentenceStart': toSentenceStart(ownerName),
        'summary.words': String(summary.words),
      }),
    );

  // The conversation has every skill that is on, and so does each task. A thread of anything else has none.
  const readListed = async (wired: WiredRead, threadID: string): Promise<ThreadSkills> => {
    if (threadID === CONVERSATION_THREAD_ID) {
      return 'all';
    }

    const taskName = await tasked.readTaskName(wired, threadID);

    return taskName === null ? null : 'all';
  };

  const skilling = skills({
    isOwner,
    readListed,
    renderOutsideText: (text) => renderOutsideText(text, newFence()),
  });

  const hostReads = buildHostReads();

  const chatting = createConversation({
    renderSystem: () => {
      const system = instructing.renderSession({
        owner,
        features: collectFeatureNames(reach.forKind(CONVERSATION_FEATURE)),
      });

      const whole = wakeAfterMs === null ? system : `${system}\n\n${IDLE_WAKE_SENTENCE}`;

      return Promise.resolve(whole);
    },
    renderCompaction,
    ownerName,
    readZone,
    ...carrying,
    wordForUser: (wired, message): Promise<string | null> =>
      running.wordForUser(wired, message, CONVERSATION_THREAD_ID),
    readDeviceName: (wired, cause) => readCauseDevice(needs.readDeviceName, wired, cause),
    readCalls: (wired, query) => running.readCalls(wired, query),
    readActionWork: needs.readActionWork,
    tellsForgets: true,
    ...(wakeAfterMs === null
      ? {}
      : {
          idleWake: {
            afterMs: wakeAfterMs,
            renderText: formatClockText,
          },
        }),
  });

  const keeping = buildNixieNotebook({
    isOwner,
    ownerName,
    describeRecord: makeDescribeRecord({
      isOwner,
      ownerName,
      readRecord: threading.readRecord,
      readTaskName: (wired, threadID): Promise<string | null> =>
        tasked.readTaskName(wired, threadID),
      readZone,
    }),
    readThreadModel: (wired, threadID): Promise<{ readonly model: string } | null> =>
      running.readThreadModel(wired, threadID),
    readZone,
  });

  const remembering = buildNixieMemory({
    isOwner,
    ownerName,
    readRecord: threading.readRecord,
    readThreadModel: (wired, threadID): Promise<{ readonly model: string } | null> =>
      running.readThreadModel(wired, threadID),
    readTranscript: (wired, action): Promise<{ readonly openedSeq: number } | null> =>
      running.readTranscript(wired, action),
  });

  const momentKeeping = buildNixieMoments({
    ownerName,
    readRecord: threading.readRecord,
    readCalls: (wired, query) => running.readCalls(wired, query),
    readThreadModel: (wired, threadID) => running.readThreadModel(wired, threadID),
    readTaskName: (wired, threadID) => tasked.readTaskName(wired, threadID),
    wordForUser: (wired, message, threadID) => running.wordForUser(wired, message, threadID),
  });

  const telling = createTime({
    readZone,
    readZoneSource: threading.readZoneSource,
    ...carrying,
  });

  const reminding = createReminders({
    threadID: CONVERSATION_THREAD_ID,
    readZone,
    minGapMinutes: 15,
    ...carrying,
  });

  const coding = buildCodeFeature({
    runner: parts.code,
    threadID: CONVERSATION_THREAD_ID,
    clock: parts.clock,
    onFailure: needs.onCodeFailure,
  });

  const execute = createExecuteSurface({
    process: parts.scripts?.process ?? null,
    words,
    ownerName,
    readZone,
    clock: parts.clock,

    // A script's thread has no transcript, so it would read no results there.
    listHiddenOperations: () => [...listContextOperations(), 'agent.read-results'],
    triggers: threading.readTriggers,
    log: needs.log,
  });

  const surfaces = needs.listSurfaces(execute);

  const collectOperations = (features: readonly Feature[]) =>
    Object.fromEntries(
      [...features, threading.owner].flatMap((feature) => Object.entries(feature.operations)),
    );

  const listTools = () => {
    const features = reach.listFeatures();

    return pickTaskTools({
      grantable: reach.listGrantable(),
      usable: reach.forKind(TASKS_FEATURE),
      triggers: NIXIE_TRIGGERS,
      operations: collectOperations(features),
      features,
      surfaces,
    });
  };

  const listTriggers = () => {
    const usable = reach.forKind(TASKS_FEATURE);

    return NIXIE_TRIGGERS.filter((trigger) => usable.includes(trigger));
  };

  const tasked = buildNixieTasks({
    threadID: CONVERSATION_THREAD_ID,
    listTools,
    listTriggers,
    toToolName: (operation) => pickToolName(operation, collectOperations(reach.listFeatures())),
    readPassed: telling.readPassed,
    renderSystem: (_wired, task) =>
      Promise.resolve(
        instructing.renderTask({
          owner,
          task: { name: task.name, brief: task.brief, restsBetweenRuns: task.isOngoing },
          hasPersona: task.context.persona,
        }),
      ),
    renderCompaction: (wired, _task, summary) => renderCompaction(wired, summary),
    listContextOperations,
    ownerName,
    isOwner,
    models: needs.modelChoice,
    wakeLimit: WAKE_LIMIT,
    rules: {
      offer: (wired, grant) =>
        needs.ruling.offerTaskRules(wired, { ...grant, actorID: actors.assistant.id }),
      takeBack: needs.ruling.takeBackTask,
    },
    ...(readCarriedTask === undefined
      ? {}
      : { readCarriedTaskID: () => readCarriedTask()?.taskID ?? null }),
  });

  const workingLine = buildNixieWorkingLine(parts, {
    readCalls: (wired, query) => running.readCalls(wired, query),
    readWaitingQuestions: needs.readWaitingQuestions,
    readPersona: instructing.readPersona,
  });

  const guest = parts.model?.sandboxes?.kind;

  // With no model the service still owns the transcript and agent.thread, which install and import
  // need, and each turn waits for a model.
  const running: AgentService = agent.create<ProviderProfile>({
    harness: parts.model?.harness ?? null,
    ...(guest === undefined ? {} : { guest: sandboxes.persistent(guest) }),
    model: needs.modelChoice.buildAgentModel({
      tasks: { feature: TASKS_FEATURE, needsPrice: tasked.needsPrice },
      readSandboxHost: needs.readSandboxHost,
      alsoWakesOn: ['rules.rule'],
      onRequestPriced: needs.onRequestPriced,
      log: needs.log,
    }),
    scrubber: needs.secretsService,
    watchedThreadID: CONVERSATION_THREAD_ID,
    readContext: makeContextReader({
      nowMs: () => parts.clock.now(),
      ownerName,

      // The read that listed the sources has ended by the time the agent asks one.
      readSkills: (query, signal) =>
        hostReads.read((wired) => skilling.catalog(wired, query, signal)),
      readTaskContext: tasked.readTaskContext,
      readWeekLine: momentKeeping.readWeekLine,
    }),
    listContextOperations,
    onTranscriptOpened: needs.onTranscriptOpened,
    words,
    ownerName,
    onUpdate: workingLine.onUpdate,
    startsLoaded: STARTS_LOADED,
    surfaces,
    toolWording: TOOL_WORDING,
    gate: skilling.makeGate(hostReads.read),
    threadNames: makeThreadNames(tasked.readTaskName),
    wordRuling: renderHeld,
    triggers: threading.readTriggers,
    listShownItems: (operation, value) => [
      ...skilling.listShownItems(operation, value),
      ...listShownMemory(operation, value),
    ],
    files: needs.files.readThreadFile,
    appVersion: NIXIE_VERSION,
    outage: parts.outage ?? null,
  });

  return {
    isOwner,
    isDrawnByCode: coding.isDrawnByCode,
    readTaskGrant: tasked.readTaskGrant,
    threads: threading,
    agent: running,

    // The check of the prompts, and the prompts without their safety part.
    instructions: {
      healthCheck: instructing.healthCheck,
      readPromptsWithoutSafety: instructing.readPromptsWithoutSafety,
    },

    // Gives the assistant the reads of the host that started, and opens the conversation's thread when
    // nothing has yet. No tool that a skill covers runs before this.
    openConversation: async (host: StartedHost) => {
      hostReads.bind(host.readPorts);

      await host.writePorts((wired) => chatting.open(wired));
    },

    // What keeps a send that the user stopped from going, and its late news from the assistant.
    guardPolicy: chatting.guardPolicy,
    guardOutbox: chatting.guardOutbox,

    // The tools a task may hold, each with the operation it runs, which an import checks each
    // carried task against.
    listTaskTools: () =>
      listTools().map((tool) => ({ name: tool.name, operation: tool.operation })),
    features: [
      chatting.feature,
      skilling.feature,
      keeping.feature,
      remembering,
      momentKeeping.feature,
      instructing.feature,
      telling.feature,
      reminding.feature,
      coding.feature,
      execute.feature,
      tasked.feature,
      workingLine.feature,
    ] as const,
  };
}

// The device the owner writes from: the one their session signed in on.
function readCauseDevice(
  readDeviceName: NixieAssistantNeeds['readDeviceName'],
  wired: WiredRead,
  cause: readonly SubjectRef[],
): Promise<string | null> {
  const session = cause.find((subject) => subject.type === SESSION_SUBJECT_TYPE);

  return session === undefined ? Promise.resolve(null) : readDeviceName(wired, session.id);
}
