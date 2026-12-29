import {
  COMPACTION_PROMPT,
  agent,
  createModelWords,
  formatClockText,
  toSentenceStart,
} from '@heynixie/agent';
import type {
  AgentOptions,
  AgentService,
  AgentSurface,
  ContextSource,
  PricedRequest,
  SummaryTarget,
  ThreadToolUses,
} from '@heynixie/agent';
import { CALL_PROMPT } from '@heynixie/calls';
import type { CallsOptions } from '@heynixie/calls';
import type { CodingOptions } from '@heynixie/coding';
import { CONVERSATION_THREAD_ID, createConversation } from '@heynixie/conversation';
import { SESSION_SUBJECT_TYPE } from '@heynixie/devices';
import type { FilesService } from '@heynixie/files';
import { DEFAULT_OWNER_NAME, collectFeatureNames, instructions } from '@heynixie/instructions';
import type {
  Actor,
  Feature,
  KernelPorts,
  Log,
  ShortIDs,
  WiredRead,
  WiredTx,
} from '@heynixie/kernel';
import { listShownItems as listShownMemory } from '@heynixie/memory';
import type { ProviderProfile } from '@heynixie/model-provider';
import type { createModels } from '@heynixie/models';
import type { ReadLinksTo as ReadMomentsOf } from '@heynixie/moments';
import { createReminders } from '@heynixie/reminders';
import { renderHeld } from '@heynixie/rules';
import type { createRules } from '@heynixie/rules';
import { sandboxes } from '@heynixie/sandboxes';
import type { SandboxHost } from '@heynixie/sandboxes';
import { WIDGET_SKILL } from '@heynixie/screens';
import { createExecuteSurface } from '@heynixie/script-surface';
import type { SecretsService } from '@heynixie/secrets';
import { skills } from '@heynixie/skills';
import { toTaskID } from '@heynixie/tasks';
import { threads } from '@heynixie/threads';
import { TIME_OPERATIONS, createTime } from '@heynixie/time';
import { buildNixieAgents } from '../agents/build-nixie-agents.ts';
import { buildProfilePorts } from '../agents/build-profile-ports.ts';
import { readInboxSkills } from '../agents/read-inbox-skills.ts';
import { readInboxWorker } from '../agents/read-inbox-worker.ts';
import { buildCodeFeature } from '../code/build-code-feature.ts';
import type { CodeWiring } from '../code/build-code-feature.ts';
import { buildNixieCoding } from '../coding/build-nixie-coding.ts';
import { buildNixieMemory } from '../memory/build-nixie-memory.ts';
import { buildLinkedMemory } from '../moments/build-linked-memory.ts';
import { buildNixieMoments } from '../moments/build-nixie-moments.ts';
import { NIXIE_VERSION } from '../nixie-version.ts';
import { buildNixieNotebook } from '../notebook/build-nixie-notebook.ts';
import { makeReadShortID } from '../notebook/make-read-short-id.ts';
import { makeDescribeRecord } from '../records/make-describe-record.ts';
import {
  CONTEXT_CALLER,
  CONVERSATION_FEATURE,
  NIXIE_TRIGGERS,
  RULE_SETTINGS,
  TASKS_FEATURE,
  TASK_SETTING_TOOLS,
  TRIGGER_DESCRIPTIONS,
  WAKE_SETTINGS,
} from '../start/constants.ts';
import type { Actors, NixieParts } from '../start/types.ts';
import { buildNixieTasks } from '../tasks/build-nixie-tasks.ts';
import type { NixieTasksOptions } from '../tasks/build-nixie-tasks.ts';
import { ABILITIES } from './abilities.ts';
import { buildHostReads } from './build-host-reads.ts';
import { buildNixieWorkingLine } from './build-nixie-working-line.ts';
import { collectNixieOperations } from './collect-nixie-operations.ts';
import { IDLE_WAKE_SENTENCE, SCRIPT_EXAMPLE, STARTS_LOADED } from './constants.ts';
import type { NixieExecute } from './list-nixie-surfaces.ts';
import { logPromptsWithoutSafety } from './log-prompts-without-safety.ts';
import { logUnusedPrompts } from './log-unused-prompts.ts';
import { makeContextReader } from './make-context-reader.ts';
import { makeThreadNames } from './make-thread-names.ts';
import { pickNixieTaskTools } from './pick-nixie-task-tools.ts';
import { SESSION_PARTS } from './session-parts.ts';
import { TOOL_WORDING } from './tool-wording.ts';

// What the capabilities table gives each caller, read at each use, because the table is made over the
// features.
export interface NixieReach {
  // Each caller's operations and triggers, in the order of the table's rows.
  readonly forKind: (kind: string) => readonly string[];
  readonly isKindNamed: (kind: string) => boolean;

  // A task keeps permission to use a tool even while this host lacks the service to run it.
  readonly listGrantable: () => readonly string[];

  // Every feature installed, some of which bring tools of their own.
  readonly listFeatures: () => readonly Feature[];
}

export interface NixieAssistantNeeds {
  readonly files: FilesService;
  readonly secretsService: Pick<SecretsService, 'scrubText' | 'scanText'>;
  readonly ruling: Pick<
    ReturnType<typeof createRules>,
    | 'readLimitsNaming'
    | 'collectWiderPlaces'
    | 'offerGrant'
    | 'parseGrantPlaces'
    | 'takeBackGrant'
    | 'trimGrant'
  >;
  readonly modelChoice: ReturnType<typeof createModels<ProviderProfile>>;

  // The way to the coding service that you connect.
  readonly codingService: CodingOptions['service'];

  // Hears what each model request used as it ends.
  readonly onRequestPriced: (wired: WiredTx, end: PricedRequest) => Promise<void>;

  // Hears of each transcript that a thread opens, with the one that ended.
  readonly onTranscriptOpened: NonNullable<AgentOptions<ProviderProfile>['onTranscriptOpened']>;

  // The status lines of the Google accounts.
  readonly googleStatus: ContextSource;

  // The accounts of yours that a task is held to.
  readonly taskAccounts: NonNullable<NixieTasksOptions['accounts']>;

  // The name of the device that a session signed in on, or null for a session nixie does not know.
  readonly readDeviceName: (wired: WiredRead, sessionID: string) => Promise<string | null>;

  // The fetched pages that a code run may read.
  readonly pages: NonNullable<CodeWiring['pages']>;

  // Each card that waits for the user.
  readonly readWaitingQuestions: KernelPorts['readWaitingQuestions'];
  readonly onRetireAgent: Parameters<typeof buildNixieAgents>[1]['onRetire'];

  // Sends a due reminder's name to the user's phone, in the commit that delivers it.
  readonly notifyDue: (wired: WiredTx, name: string) => Promise<unknown>;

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
  readonly shortIDs: Pick<ShortIDs, 'readShortID' | 'resolve'>;
}

// The conversation, the tasks and what both work with, and the services that run every thread on a
// model with what the capabilities table gives its kind.
export function buildNixieAssistant(actors: Actors, parts: NixieParts, needs: NixieAssistantNeeds) {
  const reach = needs.reach;
  const ownerName = parts.ownerName ?? DEFAULT_OWNER_NAME;
  const owner = { name: ownerName };
  const wakeAfterMs = parts.wakeAfterMs ?? null;
  const isOwner = (actor: Pick<Actor, 'id'>) => actor.id === actors.owner.id;
  const listContextOperations = () => reach.forKind(CONTEXT_CALLER);

  // It delivers each late result.
  const threading = threads.create({
    actorID: actors.assistant.id,
    resolveWorker: (wired, inboxID, cause) =>
      readInboxWorker(wired, inboxID, cause, { registry, originalActorID: actors.assistant.id }),
    userID: actors.owner.id,
    operationsFor: (kind) => [...reach.forKind(kind), ...listContextOperations()],
    isKindNamed: reach.isKindNamed,
    wakeLimit: {
      times: (wired): Promise<number> => tasked.readWakeLimit(wired),
      tells: CONVERSATION_THREAD_ID,
    },
    waits: {
      windowMs: parts.wakes?.windowMs ?? WAKE_SETTINGS.windowMs,
      recentMs: 10 * 60_000,
      recentCount: 20,
    },
    isRecordSearchable: true,
    scrubText: needs.secretsService.scrubText,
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
    onUnused: (prompts) => {
      logUnusedPrompts(needs.log, prompts);
    },
    prompts: {
      compaction: {
        ...COMPACTION_PROMPT,
        about: 'the instruction that shortens a long conversation',
      },
      call: { ...CALL_PROMPT, about: 'the instruction for talking on a call' },
    },
  });

  const renderCompaction = (
    _wired: WiredRead,
    _threadID: string,
    summary: SummaryTarget,
  ): Promise<string> =>
    Promise.resolve(
      instructing.render('compaction', {
        'owner.name': ownerName,
        'owner.nameAtSentenceStart': toSentenceStart(ownerName),
        'summary.words': String(summary.words),
      }),
    );

  const skilling = skills({
    isOwner,

    readListed: (wired, threadID, actorID) =>
      readInboxSkills(wired, threadID, actorID, { registry, tasked }),
    included: [WIDGET_SKILL],
  });

  const hostReads = buildHostReads(parts.clock);

  const chatting = createConversation({
    renderSystem: () => {
      const system = instructing.renderSession({
        owner,
        features: collectFeatureNames(reach.forKind(CONVERSATION_FEATURE)),
      });

      const whole = wakeAfterMs === null ? system : `${system}\n\n${IDLE_WAKE_SENTENCE}`;

      return Promise.resolve(whole);
    },
    readPersona: instructing.readPersona,
    renderCompaction,
    ownerName,
    readZone,
    wordForUser: (wired, message): Promise<string | null> =>
      running.wordForUser(wired, message, CONVERSATION_THREAD_ID),
    readDeviceName: (wired, cause) => {
      const session = cause.find((subject) => subject.type === SESSION_SUBJECT_TYPE);

      return session === undefined
        ? Promise.resolve(null)
        : needs.readDeviceName(wired, session.id);
    },
    readToolUses: (wired, query) => running.readToolUses(wired, query),
    ...(wakeAfterMs === null
      ? {}
      : {
          idleWake: {
            afterMs: wakeAfterMs,
            renderText: formatClockText,
          },
        }),
  });

  // The user types each command on the host, so what it does is the user's own.
  const isUser = (actor: Pick<Actor, 'id'>) => isOwner(actor) || actor.id === actors.host.id;

  const describeRecord = makeDescribeRecord({
    isOwner: isUser,
    ownerName,
    readRecord: threading.readRecord,
    readMemoryGist: (wired, action, item): Promise<string | null> =>
      remembering.readGist(wired, action, item),
    readTaskName: (wired, threadID): Promise<string | null> => tasked.readTaskName(wired, threadID),
    readToolUses: (wired, query): Promise<ThreadToolUses> => running.readToolUses(wired, query),
    readZone,
  });

  const keeping = buildNixieNotebook({
    isOwner,
    ownerName,
    describeRecord,
    readIsRetired: (wired, action, subject): Promise<boolean> =>
      remembering.readIsRetired(wired, action, subject),
    readShortID: makeReadShortID(words),
    readThreadModel: (wired, threadID) => running.readThreadModel(wired, threadID),
    readZone,
    scrubText: needs.secretsService.scrubText,
    noteChars: parts.noteChars,
  });

  const remembering = buildNixieMemory({
    isOwner: isUser,
    ownerName,
    describeRecord,
    readLinksTo: keeping.readLinksTo,
    countLinksTo: keeping.countLinksTo,
    readMomentsOf: (wired, action, items): ReturnType<ReadMomentsOf> =>
      momentKeeping.readLinksTo(wired, action, items),
    settings: parts.memory ?? {},
    scrubText: needs.secretsService.scrubText,
    readRecord: threading.readRecord,
    readToolUses: (wired, query): Promise<ThreadToolUses> => running.readToolUses(wired, query),
    readThreadModel: (wired, threadID) => running.readThreadModel(wired, threadID),
    readTranscript: (wired, action) => running.readTranscript(wired, action),
    readTaskOwnNotes: (wired, threadID): Promise<boolean> =>
      tasked.readOwnNotesGrant(wired, threadID),
  });

  const momentKeeping = buildNixieMoments({
    ownerName,
    readRecord: threading.readRecord,
    readToolUses: (wired, query): Promise<ThreadToolUses> => running.readToolUses(wired, query),
    readThreadModel: (wired, threadID) => running.readThreadModel(wired, threadID),
    readTask: async (wired, threadID) => {
      const name = await tasked.readTaskName(wired, threadID);

      return name === null ? null : { name, task: { type: 'tasks.task', id: toTaskID(threadID) } };
    },
    wordForUser: (wired, message, threadID) => running.wordForUser(wired, message, threadID),
    linked: buildLinkedMemory({ isUser, words, memory: remembering }),
  });

  const telling = createTime({
    readZone,
    readZoneSource: threading.readZoneSource,
  });

  const reminding = createReminders({
    threadID: CONVERSATION_THREAD_ID,
    readZone,
    notify: needs.notifyDue,
  });

  const coding = buildCodeFeature({
    runner: parts.code,
    threadID: CONVERSATION_THREAD_ID,
    clock: parts.clock,
    onFailure: needs.onCodeFailure,
    notes: { subjectType: 'notebook.note', read: keeping.readText },
    pages: needs.pages,
    readSkill: skilling.readFolder,
  });

  const sessions = buildNixieCoding(parts, {
    service: needs.codingService,
    wakeLimit: (wired) => tasked.readWakeLimit(wired),
    readRecord: threading.readRecord,
  });

  const execute = createExecuteSurface({
    listShownItems: skilling.listShownItems,
    process: parts.scripts?.process ?? null,
    words,
    ownerName,
    readZone,
    clock: parts.clock,

    // A script's thread has no transcript, so it would read no results there.
    listHiddenOperations: () => [...listContextOperations(), 'agent.read-results'],
    abilities: ABILITIES,
    example: SCRIPT_EXAMPLE,
    triggers: threading.readTriggers,
    log: needs.log,
  });

  const surfaces = needs.listSurfaces(execute);

  const registry = buildNixieAgents(actors, {
    ownerName,
    reach,
    surfaces,
    collectOperations: collectNixieOperations,
    memory: remembering.feature,
    accounts: needs.taskAccounts,
    pickSkills: skilling.pickNamed,
    places: needs.ruling,
    lapseDays: (parts.ruleSettings ?? RULE_SETTINGS).lapseDays.action,
    readLimitsNaming: needs.ruling.readLimitsNaming,
    readWaitingQuestions: needs.readWaitingQuestions,
    onRetire: needs.onRetireAgent,
  });

  const listTriggers = () => {
    const usable = reach.forKind(TASKS_FEATURE);

    return NIXIE_TRIGGERS.filter((trigger) => usable.includes(trigger)).map((name) => ({
      name,
      description: TRIGGER_DESCRIPTIONS[name],
    }));
  };

  const tasked = buildNixieTasks({
    threadID: CONVERSATION_THREAD_ID,
    listTools: () => pickNixieTaskTools({ reach, threadsOwner: threading.owner, surfaces }),
    listTriggers,
    settingTools: TASK_SETTING_TOOLS,
    pickSkills: skilling.pickNamed,
    accounts: needs.taskAccounts,
    readPassed: telling.readPassed,
    renderSystem: (_wired, task) =>
      Promise.resolve(
        instructing.renderTask({
          owner,
          task: { name: task.name, brief: task.brief, restsBetweenRuns: task.isOngoing },
          hasPersona: task.context.persona,
        }),
      ),
    renderCompaction,
    listContextOperations,
    time: TIME_OPERATIONS,
    ownerName,
    isOwner,
    models: needs.modelChoice,
    otherWork: [sessions.otherWork],
    ...(parts.taskRunners === undefined ? {} : { slots: parts.taskRunners }),
    rules: {
      offer: (wired, task, grant, ...args) =>
        needs.ruling.offerGrant(wired, task, { ...grant, actorID: actors.assistant.id }, ...args),
      takeBack: needs.ruling.takeBackGrant,
      trim: needs.ruling.trimGrant,
      parsePlaces: needs.ruling.parseGrantPlaces,
      collectWiderPlaces: needs.ruling.collectWiderPlaces,
    },
  });

  const workingLine = buildNixieWorkingLine(parts, {
    readToolUses: (wired, query) => running.readToolUses(wired, query),
    readWaitingQuestions: needs.readWaitingQuestions,
    readPersona: instructing.readPersona,
    listFeatures: reach.listFeatures,
  });

  const guest = parts.model?.sandboxes?.kind;

  const profilePorts = buildProfilePorts({
    registry,
    originalActorID: actors.assistant.id,
    modelChoice: needs.modelChoice,
    modelOptions: {
      readSandboxHost: needs.readSandboxHost,
      onRequestPriced: needs.onRequestPriced,
      log: needs.log,
    },
    readTaskModel: tasked.readTaskModel,
  });

  // With no model the service still owns the transcript and agent.thread, which installation
  // needs, and each turn waits for a model.
  const running: AgentService = agent.create<ProviderProfile>({
    harness: parts.model?.harness ?? null,
    ...(guest === undefined ? {} : { guest: sandboxes.persistent(guest) }),
    model: profilePorts.model,
    scrubber: needs.secretsService,
    ...(parts.loop === undefined ? {} : { loop: parts.loop }),
    watchedThreadID: CONVERSATION_THREAD_ID,
    readContext: makeContextReader({
      nowMs: () => parts.clock.now(),
      newID: () => parts.ids.uuid(),
      ownerName,
      googleStatus: needs.googleStatus,

      // The read that listed the sources has ended by the time the agent asks one.
      readSkills: (ask, signal) =>
        hostReads.read((wired) => skilling.catalog(wired, ask, signal), signal),
      readTaskContext: tasked.readTaskContext,
      readSharedMemory: profilePorts.readSharedMemory,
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
    readThreadNames: makeThreadNames(tasked.readTaskName),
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

  const readCallOpening: CallsOptions['readOpening'] = async (wired, query) => {
    const zone = await readZone(wired);

    const pinned = await remembering.readPinnedContext(wired, {
      threadID: query.threadID,
      conversationThreadID: CONVERSATION_THREAD_ID,
      zone,
      newID: () => parts.ids.uuid(),
    });

    const chat = await chatting.readRecentChat(wired, query.limit);

    return {
      pinned,
      chat: chat.map((line) => ({
        who: line.who,
        text: needs.secretsService.scrubText(line.text),
      })),
    };
  };

  return {
    isOwner,
    isCodeFile: coding.isCodeFile,
    readTaskGrant: tasked.readTaskGrant,
    agents: registry,
    threads: threading,
    agent: running,
    readShortID: hostReads.readShortID,
    resolveShortID: hostReads.resolveShortID,

    renderCallPrompt: (): Promise<string> => Promise.resolve(instructing.render('call', {})),
    readCallOpening,

    // What each start logs about the prompts.
    instructions: {
      readPromptsWithoutSafety: instructing.readPromptsWithoutSafety,
      readUnusedPrompts: instructing.readUnusedPrompts,
    },

    // Gives the assistant the reads of the host that started, and opens the conversation's thread when
    // nothing has yet. No tool that a skill covers runs before this.
    openConversation: async (host: StartedHost) => {
      hostReads.bind(host);

      await host.writePorts((wired) => chatting.open(wired));
    },

    // What keeps a send that the user stopped from going.
    guardPolicy: chatting.guardPolicy,
    features: [
      registry.feature,
      chatting.feature,
      skilling.feature,
      keeping.feature,
      remembering.feature,
      momentKeeping.feature,
      instructing.feature,
      telling.feature,
      reminding.feature,
      coding.feature,
      sessions.feature,
      execute.feature,
      tasked.feature,
      workingLine.feature,
    ] as const,
  };
}
