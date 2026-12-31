import { agent, createModelWords, formatClockText, toSentenceStart } from '@heynixie/agent';
import type { AgentService, SummaryTarget, ThreadToolUses } from '@heynixie/agent';
import type { CallsOptions } from '@heynixie/calls';
import { CONVERSATION_THREAD_ID, createConversation } from '@heynixie/conversation';
import { SESSION_SUBJECT_TYPE } from '@heynixie/devices';
import { DEFAULT_OWNER_NAME, renderAgentIdentity, renderSafetyText } from '@heynixie/instructions';
import type { Actor, Policy, WiredRead, WiredTx } from '@heynixie/kernel';
import { listShownItems as listShownMemory } from '@heynixie/memory';
import type { ProviderProfile } from '@heynixie/model-provider';
import type { ReadLinksTo as ReadMomentsOf } from '@heynixie/moments';
import { createReminders } from '@heynixie/reminders';
import { renderHeld } from '@heynixie/rules';
import { sandboxes } from '@heynixie/sandboxes';
import { WIDGET_SKILL } from '@heynixie/screens';
import { createExecuteSurface } from '@heynixie/script-surface';
import { skills } from '@heynixie/skills';
import { createLegacyTasks } from '@heynixie/tasks';
import { createTime } from '@heynixie/time';
import invariant from 'tiny-invariant';
import { buildNixieAgentLookup } from '../agents/build-nixie-agent-lookup.ts';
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
import { makeReadIsHidden } from '../records/make-read-is-hidden.ts';
import { CONTEXT_CALLER, RULE_SETTINGS } from '../start/constants.ts';
import type { Actors, NixieParts } from '../start/types.ts';
import { writeThreadUpgrade } from '../upgrade/write-thread-upgrade.ts';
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
import { SCRIPT_EXAMPLE, STARTS_LOADED } from './constants.ts';
import { makeContextReader } from './make-context-reader.ts';
import { makeReadCallOpening } from './make-read-call-opening.ts';
import { readSpecialThreadName } from './read-special-thread-name.ts';
import { TOOL_WORDING } from './tool-wording.ts';
import type { MakePreviewCapability, NixieAssistantNeeds, StartedHost } from './types.ts';

export type { NixieAssistantNeeds, NixieReach } from './types.ts';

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
    readMembershipTriggers: (wired, participant) =>
      threading.readInboxTriggers(wired, participant.inboxID),
  });

  const legacy = createLegacyTasks(
    (wired, inboxID): Promise<unknown> => running.eraseTranscript(wired, 'tasks', inboxID),
    parts.threadUpgrade === 'convert',
  );

  const timed = buildNixieTimedInput(
    ordinary,
    (): ReturnType<typeof createConversation>['ordinary'] => chatting.ordinary,
    {
      ownerName,
      originalActorID: actors.assistant.id,
      isUser: (actorID): boolean => actorID === actors.owner.id || actorID === actors.host.id,
      readRegistry: (): ReturnType<typeof buildNixieAgents> => registry,
      listColumn: reach.forKind,
    },
  );

  const inboxes = buildNixieThreads({
    actors,
    parts,
    reach,
    readOrdinary: (): ReturnType<typeof createConversation>['ordinary'] => chatting.ordinary,
    readRegistry: (): ReturnType<typeof buildNixieAgents> => registry,
    readWakeLimit: (wired): Promise<number> => chatting.readWakeLimit(wired),
    triggerTargets: {
      ...timed.triggerTargets,
      readHeldLegacyStarts: (...args) => chatting.readHeldLegacyStarts(...args),
      writeImportedBrief: (...args) => chatting.writeImportedTriggerBrief(...args),
    },
    recordedMessageTypes: legacy.historyMessageTypes,
    ...(parts.threadUpgrade === 'convert' || parts.threadUpgrade === 'mark'
      ? {
          prepare: (wired: WiredTx): Promise<void> =>
            parts.threadUpgrade === 'mark'
              ? chatting.markLegacyThreadsConverted(wired)
              : writeThreadUpgrade(wired, {
                  registry,
                  actors,
                  models: needs.modelChoice,
                  conversation: chatting,
                  legacy,
                  threading,
                  telling,
                  reminding,
                  ruling: needs.ruling,
                }),
        }
      : {}),
    scrubText: needs.secretsService.scrubText,
    giveFiles: needs.files.give,
    wordRecent: (wired, recent, threadID): Promise<string | null> =>
      running.wordMessage(wired, recent, threadID),
  });

  const threading = inboxes.threading;
  const readZone = threading.readZone;

  // The user types each command on the host, so what it does is the user's own.
  const isUser = (actor: Pick<Actor, 'id'>) => isOwner(actor) || actor.id === actors.host.id;

  const agentLookup = buildNixieAgentLookup({
    isUser,
    originalActorID: actors.assistant.id,
    readRegistry: (): ReturnType<typeof buildNixieAgents> => registry,
  });

  const readIsHidden = makeReadIsHidden([
    (wired, actor, subject): Promise<boolean> => remembering.readIsHidden(wired, actor, subject),
    (wired, actor, subject): Promise<boolean> => keeping.readIsHidden(wired, actor, subject),
    (wired, actor, subject): Promise<boolean> => momentKeeping.readIsHidden(wired, actor, subject),
  ]);

  const words = createModelWords({ readZone, files: needs.files.readThreadFile, readIsHidden });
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

    readListed: (wired, threadID, actorID) => readInboxSkills(wired, threadID, actorID, registry),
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
    ordinary: { ...ordinary, readImportedWords: legacy.readImportedWords },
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

  const describeRecord = makeDescribeRecord({
    isOwner: isUser,
    ownerName,
    readRecord: threading.readRecord,
    readOrdinary: (): ReturnType<typeof createConversation>['ordinary'] => chatting.ordinary,
    readMemoryGist: (wired, action, item): Promise<string | null> =>
      remembering.readGist(wired, action, item),
    readToolUses: (wired, query): Promise<ThreadToolUses> => running.readToolUses(wired, query),
    readZone,
  });

  const keeping = buildNixieNotebook({
    isOwner,
    agents: agentLookup,
    readIsHidden,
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
    agents: agentLookup,
    readAgentName: agentLookup.readAgentName,
    readIsHidden,
    ownerName,
    describeRecord,
    readLinksTo: keeping.readLinksTo,
    countLinksTo: keeping.countLinksTo,
    readMomentsOf: (wired, action, items): ReturnType<ReadMomentsOf> =>
      momentKeeping.readLinksTo(wired, action, items),
    settings: parts.memory ?? {},
    scrubText: needs.secretsService.scrubText,
    readRecord: threading.readRecord,
    ordinary: chatting.ordinary,
    readToolUses: (wired, query): Promise<ThreadToolUses> => running.readToolUses(wired, query),
    readThreadModel: (wired, threadID): Promise<{ readonly model: string } | null> =>
      running.readThreadModel(wired, threadID),
    readTranscript: (wired, action): Promise<{ readonly openedSeq: number } | null> =>
      running.readTranscript(wired, action),
    readOrdinaryOwnNotes: async (wired, threadID) =>
      (await inboxes.readParticipation(wired, threadID)) !== null,
  });

  const momentKeeping = buildNixieMoments({
    agents: agentLookup,
    readRecord: threading.readRecord,
    ordinary: chatting.ordinary,
    readToolUses: (wired, query): Promise<ThreadToolUses> => running.readToolUses(wired, query),
    readThreadModel: (wired, threadID) => running.readThreadModel(wired, threadID),
    wordForUser: (wired, message, threadID) => running.wordForUser(wired, message, threadID),
    linked: buildLinkedMemory({ isUser, words, memory: remembering }),
  });

  const telling = createTime({ readZone, readZoneSource: threading.readZoneSource });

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
    accounts: needs.agentAccounts,
    pickSkills: skilling.pickNamed,
    places: needs.ruling,
    lapseDays: (parts.ruleSettings ?? RULE_SETTINGS).lapseDays.action,
    readWaitingQuestions: needs.readWaitingQuestions,
    readRetirementWork: async (wired, agentID) => {
      const schedules = await chatting.readSchedulesForAgent(wired, agentID);
      const memberships = await chatting.ordinary?.readAgentMemberships(wired, agentID);

      const triggers: { id: string; label: string; text: string }[] = [];

      for (const membership of memberships ?? []) {
        for (const trigger of await threading.readInboxTriggers(wired, membership.inboxID)) {
          triggers.push({
            id: trigger.triggerID,
            label: 'Trigger to stop',
            text: trigger.note ?? trigger.triggerID,
          });
        }
      }

      return [
        ...schedules.map((item) => ({
          id: item.scheduleID,
          label: 'Scheduled thread to cancel',
          text: item.message,
        })),
        ...triggers,
      ];
    },
    onRetire: async (wired, agentID) => {
      await needs.onRetireAgent(wired, agentID);
      await chatting.cancelSchedulesForAgent(wired, agentID);

      const memberships = await chatting.ordinary?.readAgentMemberships(wired, agentID);

      const stopped: { triggerID: string; threadID: string; note: string | null }[] = [];

      for (const membership of memberships ?? []) {
        const ended = await threading.stopTriggersForInbox(wired, membership.inboxID);

        for (const trigger of ended) {
          stopped.push({
            triggerID: trigger.triggerID,
            threadID: membership.threadID,
            note: trigger.note,
          });
        }
      }

      await chatting.stopTurnsForAgent(wired, agentID);

      return stopped;
    },
    readCloneTexts: (wired, source) =>
      instructing.readAgentTexts(wired, {
        ...source.profile,
        agentID: source.identity.agentID,
        usesLegacyPersona: source.identity.isOriginal,
      }),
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
    readThreadNames: readSpecialThreadName,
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
    readRecordedMessage: threading.readRecordedMessage,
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

    const names = new Set(tools.map((tool) => tool.name));

    const discovery =
      names.has('tool_search') && names.has('tool_call')
        ? 'Find other tools with tool_search and run them through tool_call.'
        : null;

    return [
      renderAgentIdentity(bound.profile.name, bound.memory),
      texts.instructions?.trim(),
      call,
      discovery,
    ]
      .filter(Boolean)
      .join('\n\n');
  };

  return {
    isOwner,
    inspection,
    isCodeFile: coding.isCodeFile,
    agents: registry,
    readParticipation: inboxes.readParticipation,
    threads: threading,
    agent: running,
    readShortID: hostReads.readShortID,
    resolveShortID: hostReads.resolveShortID,

    readCallPrompt,
    readCallOpening: makeReadCallOpening({
      readAgent: registry.readByActor,
      readChat: chatting.readRecentChat,
      readMemoryIndex: remembering.readIndexText,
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

      await host.writePorts(chatting.open);
    },

    conversation: chatting,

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
      legacy.feature,
      workingLine.feature,
    ] as const,
  };
}
