import { agent, createModelWords, formatClockText, toSentenceStart } from '@heynixie/agent';
import type { AgentService, SummaryTarget, ThreadToolUses } from '@heynixie/agent';
import type { CallsOptions } from '@heynixie/calls';
import { CONVERSATION_THREAD_ID, createConversation } from '@heynixie/conversation';
import { SESSION_SUBJECT_TYPE } from '@heynixie/devices';
import {
  DEFAULT_OWNER_NAME,
  collectFeatureNames,
  renderAgentIdentity,
  renderSafetyText,
} from '@heynixie/instructions';
import type { Actor, Policy, WiredRead } from '@heynixie/kernel';
import { listShownItems as listShownMemory } from '@heynixie/memory';
import type { ProviderProfile } from '@heynixie/model-provider';
import type { ReadLinksTo as ReadMomentsOf } from '@heynixie/moments';
import { createReminders } from '@heynixie/reminders';
import { renderHeld } from '@heynixie/rules';
import { sandboxes } from '@heynixie/sandboxes';
import { WIDGET_SKILL } from '@heynixie/screens';
import { createExecuteSurface } from '@heynixie/script-surface';
import { skills } from '@heynixie/skills';
import { toTaskID } from '@heynixie/tasks';
import { TIME_OPERATIONS, createTime } from '@heynixie/time';
import invariant from 'tiny-invariant';
import { buildNixieAgents } from '../agents/build-nixie-agents.ts';
import { buildOrdinaryOptions } from '../agents/build-ordinary-options.ts';
import { buildProfilePorts } from '../agents/build-profile-ports.ts';
import { readInboxSkills } from '../agents/read-inbox-skills.ts';
import { buildCodeFeature } from '../code/build-code-feature.ts';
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
} from '../start/constants.ts';
import type { Actors, NixieParts } from '../start/types.ts';
import { buildNixieTasks } from '../tasks/build-nixie-tasks.ts';
import { ABILITIES } from './abilities.ts';
import { bindNixieLiveToolResults } from './bind-nixie-live-tool-results.ts';
import { buildHostReads } from './build-host-reads.ts';
import { buildNixieInspection } from './build-nixie-inspection.ts';
import { buildNixieInstructions } from './build-nixie-instructions.ts';
import { buildNixiePromptPorts } from './build-nixie-prompt-ports.ts';
import { buildNixieThreads } from './build-nixie-threads.ts';
import { buildNixieTimedInput } from './build-nixie-timed-input.ts';
import { buildNixieWorkingLine } from './build-nixie-working-line.ts';
import { collectNixieOperations } from './collect-nixie-operations.ts';
import { IDLE_WAKE_SENTENCE, SCRIPT_EXAMPLE, STARTS_LOADED } from './constants.ts';
import { makeContextReader } from './make-context-reader.ts';
import { makeReadCallOpening } from './make-read-call-opening.ts';
import { makeThreadNames } from './make-thread-names.ts';
import { openNixieConversation } from './open-nixie-conversation.ts';
import { pickNixieTaskTools } from './pick-nixie-task-tools.ts';
import { TOOL_WORDING } from './tool-wording.ts';
import type { MakePreviewCapability, NixieAssistantNeeds, StartedHost } from './types.ts';

export type { NixieAssistantNeeds, NixieReach } from './types.ts';

// The conversation, the tasks and what both work with, and the services that run every thread on a
// model with what the capabilities table gives its kind.
export function buildNixieAssistant(actors: Actors, parts: NixieParts, needs: NixieAssistantNeeds) {
  const reach = needs.reach;
  const ownerName = parts.ownerName ?? DEFAULT_OWNER_NAME;
  const owner = { name: ownerName };
  const wakeAfterMs = parts.wakeAfterMs ?? null;
  const isOwner = (actor: Pick<Actor, 'id'>) => actor.id === actors.owner.id;
  const listContextOperations = () => reach.forKind(CONTEXT_CALLER);

  const ordinary = buildOrdinaryOptions({
    actors,
    readRegistry: (): ReturnType<typeof buildNixieAgents> => registry,
    models: needs.modelChoice,
    files: needs.files,
    scrubText: needs.secretsService.scrubText,
    stopMembershipTriggers: (wired, participant) =>
      threading.stopTriggersForInbox(wired, participant.inboxID),
    ...(parts.taskRunners === undefined ? {} : { slots: parts.taskRunners }),
  });

  const timed = buildNixieTimedInput(
    ordinary,
    (): ReturnType<typeof createConversation>['ordinary'] => chatting.ordinary,
  );

  const inboxes = buildNixieThreads({
    actors,
    parts,
    reach,
    readOrdinary: (): ReturnType<typeof createConversation>['ordinary'] => chatting.ordinary,
    readRegistry: (): ReturnType<typeof buildNixieAgents> => registry,
    readWakeLimit: (wired): Promise<number> => chatting.readWakeLimit(wired),
    triggerTargets: timed.triggerTargets,
    scrubText: needs.secretsService.scrubText,
    giveFiles: needs.files.give,
    wordRecent: (wired, recent, threadID): Promise<string | null> =>
      running.wordMessage(wired, recent, threadID),
  });

  const threading = inboxes.threading;
  const readZone = threading.readZone;
  const words = createModelWords({ readZone, files: needs.files.readThreadFile });
  const readPolicy: Policy = (wired, input) => policy(wired, input);

  const prompts = buildNixiePromptPorts({
    actors,
    hasIdleWake: wakeAfterMs !== null,
    renderPolicy: readPolicy,
    owner,
    openTools: (step) => running.openTools(step),
    readRegistry: (): ReturnType<typeof buildNixieAgents> => registry,
    readOrdinary: (): ReturnType<typeof createConversation>['ordinary'] => chatting.ordinary,
  });

  const instructing = buildNixieInstructions(isOwner, prompts.ports, needs.log);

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
    readPrompt: async (tx, inboxID, context) => {
      const facts = await prompts.readTurnFacts(tx.wired, inboxID, context);

      invariant(facts !== null, 'an ordinary turn has an active prompt profile');

      const rendered = await instructing.renderThread(tx.wired, facts);
      const texts = await instructing.readAgentTexts(tx.wired, facts.profile);

      return { ...rendered, persona: texts.persona ?? '' };
    },
    ordinary,
    renderSystem: (_wired, inboxID) => {
      const features = collectFeatureNames(reach.forKind(CONVERSATION_FEATURE));
      const system = instructing.renderSession({ owner, features });
      const explainsIdle = wakeAfterMs !== null && inboxID === CONVERSATION_THREAD_ID;
      const whole = explainsIdle ? `${system}\n\n${IDLE_WAKE_SENTENCE}` : system;

      return Promise.resolve(whole);
    },
    readPersona: instructing.readPersona,
    renderCompaction,
    ownerName,
    readZone,
    wordForUser: (wired, message, inboxID): Promise<string | null> =>
      running.wordForUser(wired, message, inboxID ?? CONVERSATION_THREAD_ID),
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
    readTaskOwnNotes: async (wired, threadID): Promise<boolean> => {
      const participant = await chatting.ordinary?.readParticipation(wired, threadID);

      return participant === null || participant === undefined
        ? tasked.readOwnNotesGrant(wired, threadID)
        : true;
    },
  });

  const momentKeeping = buildNixieMoments({
    ownerName,
    readRecord: threading.readRecord,
    ordinary: chatting.ordinary,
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
    addressing: timed.reminderAddressing,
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
    wakeLimit: (wired) => chatting.readWakeLimit(wired),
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
    listHiddenOperations: () => [
      ...listContextOperations(),
      'agent.read-results',
      'models.inspect-reply-reference',
      'models.inspect-request-reference',
      'instructions.render-reference',
    ],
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
    collectOperations: (features) => collectNixieOperations([...features, threading.owner]),
    memory: remembering.feature,
    accounts: needs.taskAccounts,
    pickSkills: skilling.pickNamed,
    places: needs.ruling,
    lapseDays: (parts.ruleSettings ?? RULE_SETTINGS).lapseDays.action,
    readLimitsNaming: needs.ruling.readLimitsNaming,
    readWaitingQuestions: needs.readWaitingQuestions,
    readRetirementWork: async (wired, agentID) => {
      const schedules = await chatting.readSchedulesForAgent(wired, agentID);

      return schedules.map((item) => ({
        id: item.scheduleID,
        label: 'Scheduled thread to cancel',
        text: item.message,
      }));
    },
    onRetire: async (wired, agentID) => {
      await needs.onRetireAgent(wired, agentID);
      await chatting.cancelSchedulesForAgent(wired, agentID);
    },
    readCloneTexts: (wired, source) =>
      instructing.readAgentTexts(wired, {
        ...source.profile,
        agentID: source.identity.agentID,
        usesLegacyPersona: source.identity.isOriginal,
      }),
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
    readParticipation: inboxes.readParticipation,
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
      readAccess: profilePorts.readContextAccess,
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
    pickLiveToolResults: () => liveToolResults,
    appVersion: NIXIE_VERSION,
    outage: parts.outage ?? null,
  });

  const policy = registry.guardPolicy(chatting.guardPolicy(needs.ruling.policy));

  const inspection = buildNixieInspection({
    actors,
    requests: running.requestInspector,
    readOrdinary: () => chatting.ordinary,
    registry,
    readRecord: threading.readRecord,
    readCause: threading.readCause,
    policy,
    requestCopyPolicy: needs.ruling.policy,
    nowMs: () => parts.clock.now(),
  });

  const inspectionResults = needs.modelChoice.buildInspectionResults(inspection);
  const liveToolResults = bindNixieLiveToolResults(inspectionResults, instructing.renderResults);

  const readCallPrompt: CallsOptions['renderInstructions'] = async (wired, actorID, tools) => {
    const bound = await prompts.readCallProfile(wired, actorID, tools);
    const texts = await instructing.readAgentTexts(wired, bound.profile);

    const call = instructing.render(
      'call',
      { outsideSafety: renderSafetyText(ownerName) },
      texts.persona ?? '',
    );

    return [renderAgentIdentity(bound.profile.name, bound.memory), texts.instructions?.trim(), call]
      .filter(Boolean)
      .join('\n\n');
  };

  return {
    isOwner,
    inspection,
    isCodeFile: coding.isCodeFile,
    readTaskGrant: tasked.readTaskGrant,
    agents: registry,
    readParticipation: inboxes.readParticipation,
    threads: threading,
    timed: {
      cancelSchedulesForAgent: chatting.cancelSchedulesForAgent,
      stopTriggersForInbox: threading.stopTriggersForInbox,
    },
    agent: running,
    readShortID: hostReads.readShortID,
    resolveShortID: hostReads.resolveShortID,

    readCallPrompt,
    readCallOpening: makeReadCallOpening({
      readAgent: registry.readByActor,
      readChat: chatting.readRecentChat,
      readPinned: remembering.readPinnedContext,
      readZone,
      newID: () => parts.ids.uuid(),
      scrubText: needs.secretsService.scrubText,
    }),
    liveToolResults,

    // What each start logs about the prompts.
    instructions: {
      readPromptsWithoutSafety: instructing.readPromptsWithoutSafety,
      readUnusedPrompts: instructing.readUnusedPrompts,
    },

    // Gives the assistant the reads of the host that started, and opens the conversation's thread when
    // nothing has yet. No tool that a skill covers runs before this.
    openConversation: async (host: StartedHost, capability?: MakePreviewCapability) => {
      hostReads.bind(host);
      prompts.bind(capability ?? null);

      await host.writePorts((wired) => openNixieConversation(wired, chatting, tasked));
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
      instructing.withRender,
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
