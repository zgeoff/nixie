import { AGENT_SUBJECT_TYPE } from '@heynixie/agents';
import { createATCCoding } from '@heynixie/coding-atc';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { SESSION_SUBJECT_TYPE, createDevices } from '@heynixie/devices';
import { toKeylessPayload } from '@heynixie/files';
import { ACCOUNT_SUBJECT_TYPE } from '@heynixie/google';
import { createHealth, createWorkCheck } from '@heynixie/health';
import { buildSignInReturnURL } from '@heynixie/http-surface';
import { DEFAULT_OWNER_NAME } from '@heynixie/instructions';
import { createKernelPorts } from '@heynixie/kernel';
import type { OperationsOf, WiredRead } from '@heynixie/kernel';
import { createLogExport } from '@heynixie/log-export';
import { scrubLog } from '@heynixie/logger';
import { createMCP } from '@heynixie/mcp';
import { createRequestCopies, toKeylessCopyPayload } from '@heynixie/models';
import { canHoldRegistration, createNotifications } from '@heynixie/notifications';
import { createFrankfurterRates } from '@heynixie/rates-frankfurter';
import { createRules } from '@heynixie/rules';
import { createScreens } from '@heynixie/screens';
import { createKagiSearch } from '@heynixie/search-kagi';
import { secrets } from '@heynixie/secrets';
import type { SecretsService } from '@heynixie/secrets';
import { CAPSOLVER_HOST } from '@heynixie/solver-capsolver';
import { createSpending } from '@heynixie/spending';
import { createVault } from '@heynixie/vault';
import type { Vault } from '@heynixie/vault';
import { createWallet } from '@heynixie/wallet';
import invariant from 'tiny-invariant';
import { buildAgentModelAccess } from '../agents/build-agent-model-access.ts';
import { readAgentPlaces } from '../agents/read-agent-places.ts';
import { readCallAgent } from '../agents/read-call-agent.ts';
import { buildComputerFeature } from '../computer/build-computer-feature.ts';
import { makeSiteDeniedRead } from '../computer/make-site-denied-read.ts';
import { buildNixieFiles } from '../files/build-nixie-files.ts';
import { buildNixieGoogle } from '../google/build-nixie-google.ts';
import { buildNixieAssistant } from '../loop/build-nixie-assistant.ts';
import type { NixieAssistantNeeds, NixieReach } from '../loop/build-nixie-assistant.ts';
import { buildNixiePlaces } from '../places/build-nixie-places.ts';
import { buildNixieStarterRules } from '../rules/build-nixie-starter-rules.ts';
import { buildSystemCallers } from '../rules/build-system-callers.ts';
import { makeShippedNoteCheck } from '../rules/make-shipped-note-check.ts';
import { makeGuestScan } from '../sandboxes/make-guest-scan.ts';
import { makeLastWriterRead } from '../screens/make-last-writer-read.ts';
import type { NixieRuntime } from '../types.ts';
import { buildNixieWeb } from '../web-pages/build-nixie-web.ts';
import { makeTranscriptRead } from '../web-pages/make-transcript-read.ts';
import { buildNixieCalls } from './build-nixie-calls.ts';
import { buildNixieConsent } from './build-nixie-consent.ts';
import { buildNixieImages } from './build-nixie-images.ts';
import { buildNixieMail } from './build-nixie-mail.ts';
import { buildNixieModels } from './build-nixie-models.ts';
import { buildNixieRecordings } from './build-nixie-recordings.ts';
import { buildNixieSearch } from './build-nixie-search.ts';
import { buildNixieServices } from './build-nixie-services.ts';
import { buildNixieTexts } from './build-nixie-texts.ts';
import { buildThreadLink } from './build-thread-link.ts';
import {
  DEFAULT_RATES_URL,
  FAILED_PAGES_KEPT,
  NOTICE_WAITS,
  PACKAGE_REGISTRY,
  PAID_TOOLS,
  PENDING_NOTICE_AFTER_MS,
  READER_KIND,
  RULE_SETTINGS,
  WALLET_CONVERSION_MARGIN,
  WEB_TRANSPORT,
  WIDGET_FILE_LIMITS,
} from './constants.ts';
import { listSessionKinds } from './list-session-kinds.ts';
import { makeNoticeLinkRead } from './make-notice-link-read.ts';
import { makeSandboxLog } from './make-sandbox-log.ts';
import { pickTextsSettings } from './pick-texts-settings.ts';
import type { Actors, NixieParts } from './types.ts';

export type NixieFeatures = ReturnType<typeof buildNixieFeatures>;

// Every operation the standard distribution installs, which the capabilities table has a row for.
export type NixieOperations = OperationsOf<NixieFeatures['features'], NixieFeatures['services']>;

// The features and services of the standard distribution, from top to bottom. A part that needs one
// made further down names it inside a function, which nobody calls before the host runs. With no
// model, each turn waits for one, and every feature's tables and operations are still there.
export function buildNixieFeatures(
  actors: Actors,
  parts: NixieParts,
  reach: NixieReach,
  listSurfaces: NixieAssistantNeeds['listSurfaces'],
) {
  const ports = createKernelPorts();
  const origin = parts.origin ?? null;
  const returnURL = origin === null ? null : buildSignInReturnURL(origin);
  const readerTokenDigests = parts.readerTokenDigests ?? [];

  const devices = createDevices({
    sessionKinds: listSessionKinds(actors, readerTokenDigests.length > 0),
    fixedTokens: readerTokenDigests.map((digest) => ({ sessionKind: READER_KIND, digest })),
    origin,
    transport: WEB_TRANSPORT,
    ...(parts.passkeyWindowMinutes === undefined
      ? {}
      : { passkeyWindowMinutes: parts.passkeyWindowMinutes }),

    // You can still end the call that a browser carries once that browser has locked itself.
    whileLocked: [{ operation: 'calls.hang-up', by: 'idle' }],
    onSessionEnd: [
      (wired, sessionID, how) => screens.handleSessionEnd(wired, sessionID, how),
      (wired, sessionID) => notifications.handleSessionEnd(wired, sessionID),
      (wired, sessionID) => calls.handleSessionEnd(wired, sessionID),
    ],
    onLockByHand: [(wired, sessionID) => calls.handleLock(wired, sessionID)],

    // The vault reads a passkey through devices, so each takes the other's ports as it calls them.
    passkeyHooks: {
      onAdded: (wired, added) => vault.passkeyHooks.onAdded(wired, added),
      onEnd: (wired, passkeyID) => vault.passkeyHooks.onEnd(wired, passkeyID),
      readNeeds: (wired, passkeyID) => vault.passkeyHooks.readNeeds(wired, passkeyID),
    },
  });

  const vault: Vault = createVault({
    clock: parts.clock,
    isPasskeyLive: devices.isPasskeyLive,
    hasPasskeyEnded: devices.hasPasskeyEnded,
    readAskedAction: ports.readAskedAction,
    readActionWork: ports.readActionWork,

    // The browser that the computer opens. Secrets checks each fill, and the computer types it.
    browser: {
      viewType: 'computer.view',
      readView: (wired: WiredRead, viewID: string) => computer.readView(wired, viewID),
      fillPage: (request, view) =>
        secretsService.unsealing.fillPage(request, (fill) => computer.fillPage(fill, view)),
      readLanding: (view, asked) => computer.readLanding(view, asked),
      readPageCopy: (view, signal) => computer.readPageCopy(view, signal),
      clearSite: (wired, origins) => computer.clearSite(wired, origins),
    },
    isWider: (wired, from, to) => ruling.isWider(wired, from, to),
    readGetsMail: (wired, username) => mail.readGetsMail(wired, username),
    takesCards: true,
    opens: { 'wallet.pay': (wired, input) => wallet.readRefsToOpen(wired, input) },
    ownerName: parts.ownerName ?? DEFAULT_OWNER_NAME,
    pendingNoticeAfterMs: parts.vaultSettings?.pendingNoticeAfterMs ?? PENDING_NOTICE_AFTER_MS,
    failedPagesKept: parts.vaultSettings?.failedPagesKept ?? FAILED_PAGES_KEPT,
  });

  const secretsService: SecretsService = secrets.create({
    alsoKnown: parts.mountedSecrets ?? new Set(),
    keyHolder: vault.keyHolder,
    browsers: {
      isSessionOpen: devices.isSessionOpen,
      sessionType: SESSION_SUBJECT_TYPE,
      returnURL,
    },
  });

  const log = scrubLog(parts.log, secretsService.scrubText);
  const sandboxLog = makeSandboxLog(log);
  const files = buildNixieFiles(parts.fileStorage ?? null, secretsService.scrubBytes);

  // The threads service reads the zone from your messages.
  const readZone = (wired: WiredRead): Promise<string> => assistant.threads.readZone(wired);

  const own = buildNixieServices(readZone, {
    runtime: pickSandboxRuntime(parts),
    guestProxies: parts.guestProxies ?? null,
    scan: makeGuestScan(
      secretsService.scanText,
      secretsService.unsealing.pageChecks.findRequestRefusal,
    ),
    onFailure: sandboxLog.logSandboxFailure,
  });

  const searching = buildNixieSearch(parts.encoder ?? null, parts.ownerName ?? null, log);
  const texts = buildNixieTexts(parts.textsSettings ?? pickTextsSettings({}));

  const google = buildNixieGoogle(parts, {
    readZone,
    readShortID: (wired, subject) => assistant.readShortID(wired, subject),
    tagLinks: (wired, action, read) => web.tagLinks(wired, action, read),
  });

  const places = buildNixiePlaces(actors, {
    own: [texts.readOwnPlaces, google.readOwnPlaces],
    scrubText: secretsService.scrubText,
  });

  const ruleSettings = parts.ruleSettings ?? RULE_SETTINGS;
  const starterRules = buildNixieStarterRules(CAPSOLVER_HOST);

  const ruling = createRules({
    starterRules,
    callers: {
      listAgents: () =>
        Promise.resolve(
          assistant.agents.directory.listAgents().map((agent) => ({
            subject: { type: AGENT_SUBJECT_TYPE, id: agent.agentID },
            actorID: agent.actorID,
            name: agent.name,
            state: agent.state,
          })),
        ),
      system: buildSystemCallers(actors),
    },
    isShippedNote: makeShippedNoteCheck(starterRules),
    placeLists: {
      ...places.lists,
      '@assistant': (wired, place) => mail.isOwnAddress(wired, place),
    },
    cardOffers: places.readOffers,
    readNamedUses: (wired, subjects) =>
      wired.readInstalled().subjectTypes.has('vault.group')
        ? vault.readNamedGroups(wired, subjects)
        : Promise.resolve([]),
    suggest: ruleSettings.suggest,
    laterTimes: ruleSettings.laterTimes,
    news: { threadID: CONVERSATION_THREAD_ID },

    // A card about a push would otherwise send the next push.
    waiting: { readQuestions: ports.readWaitingQuestions, leavesOut: ['notifications.push'] },
    consent: buildNixieConsent(
      actors,
      { canTap: origin !== null, isPresent: devices.isPresent },
      ruleSettings.lapseDays,
    ),
    readZone,
    readPlaceScope: (wired, actorID) => readAgentPlaces(wired, actorID, assistant.agents),
  });

  const requestCopies =
    parts.requestCopies === undefined
      ? null
      : createRequestCopies({
          ...parts.requestCopies,
          scrubText: secretsService.scrubText,
          ownerActorID: actors.owner.id,
        });

  const modelChoice = buildNixieModels(
    parts.model ?? null,
    requestCopies,
    parts.keyWarnDays,
    buildAgentModelAccess(() => ({ ownerID: actors.owner.id, registry: assistant.agents })),
  );

  const rates = createFrankfurterRates({ url: parts.ratesURL ?? DEFAULT_RATES_URL });

  const mcp = createMCP({
    usableBy: ['you', 'conversation', 'calls'],
    clock: parts.clock,
    news: { threadID: CONVERSATION_THREAD_ID },
    returnURL,
    settings: parts.mcp ?? {},
    localOrigins: (parts.networkSettings?.localOrigins ?? []).filter(
      (local) => parts.toolServerOrigins?.includes(local) !== true,
    ),
  });

  const spending = createSpending({
    tools: PAID_TOOLS,
    findPrice: modelChoice.findPrice,
    readZone,
    show:
      parts.displayCurrency === undefined
        ? null
        : {
            currency: parts.displayCurrency,
            rates,
          },
  });

  const recordings = buildNixieRecordings(parts.clock, spending.paidFor('recordings.ask'));

  const assistant = buildNixieAssistant(actors, parts, {
    codingService: parts.codingService ?? createATCCoding({ clock: parts.clock }),
    files,
    secretsService,
    ruling,
    modelChoice,
    onRequestPriced: spending.recordRequest,

    // A thread's first transcript ends none.
    onTranscriptOpened: async (wired, opened) => {
      if (opened.endedID !== null) {
        await web.endTranscript(wired, opened.endedID);
      }
    },
    googleStatus: google.statusContext,
    agentAccounts: { types: [ACCOUNT_SUBJECT_TYPE], list: google.readAccounts },
    pages: {
      subjectType: 'web.page',
      read: (wired, action, pageID) => web.readPageText(wired, action, pageID),
    },
    readDeviceName: devices.readDeviceName,
    readWaitingQuestions: ports.readWaitingQuestions,
    onRetireAgent: (wired, agentID): Promise<void> =>
      calls.endForAgent(
        wired,
        { type: AGENT_SUBJECT_TYPE, id: agentID },
        assistant.threads.readCause,
      ),

    // A tap on a due reminder's notice opens the thread it came to, and quiet hours hold it.
    notifyDue: (wired, name, threadID) =>
      notifications.notify(wired, {
        text: name,
        isUrgent: false,
        link: buildThreadLink(threadID),
      }),
    readSandboxHost: own.readHost,
    log,
    onCodeFailure: sandboxLog.logCodeFailure,
    reach,
    listSurfaces,
  });

  const computer = buildComputerFeature({
    computer: parts.computer,
    settings: parts.computerSettings,
    clock: parts.clock,
    threadID: CONVERSATION_THREAD_ID,
    ownerName: parts.ownerName ?? DEFAULT_OWNER_NAME,
    scanText: secretsService.scanText,
    pageChecks: secretsService.unsealing.pageChecks,
    readLinkAddress: (wired, action, linkID) => web.readLinkAddress(wired, action, linkID),
    isSiteDenied: makeSiteDeniedRead(ruling.policy, actors.assistant),
    timeZone: () => parts.homeZone,
  });

  const wallet = createWallet({
    checkout: {
      viewType: 'computer.view',
      readView: computer.readView,
      fill: (request, view, finish) =>
        secretsService.unsealing.fillPage(request, async (fill) => {
          const report = await computer.fillPage(fill, view);

          return finish(report);
        }),
      readLanding: computer.readLanding,
      readPageCopy: computer.readPageCopy,
    },
    cards: {
      entryType: 'vault.entry',
      groupType: 'vault.group',
      readCard: vault.readCard,
      listCards: vault.listCards,
      seal: vault.sealCard,
    },
    isOwner: (actor) => actor.id === actors.owner.id,
    ownerName: parts.ownerName ?? DEFAULT_OWNER_NAME,

    // nothing pays without a computer, so nothing asks for the rates
    rates: parts.computer === undefined ? null : rates,
    conversionMargin: parts.walletConversionMargin ?? WALLET_CONVERSION_MARGIN,
  });

  const imaging = buildNixieImages({
    isOwner: assistant.isOwner,
    isCodeFile: assistant.isCodeFile,
    paid: spending.paidFor('images.draw'),
    readShortID: assistant.readShortID,
    resolveShortID: assistant.resolveShortID,
    clock: parts.clock,
  });

  const web = buildNixieWeb(parts, {
    search: createKagiSearch(parts.web?.search),
    secretsService,
    paid: spending.paidFor('web.search'),
    threads: assistant.threads,
    readTranscript: makeTranscriptRead({
      agent: assistant.agent,
      readAskingCall: (wired, action) => calls.readAskingCall(wired, action),
    }),
  });

  const mail = buildNixieMail(actors, parts, {
    isYours: places.lists['@owner'],
    tagLinks: web.tagLinks,
    scrubText: secretsService.scrubText,
  });

  const screens: ReturnType<typeof createScreens> = createScreens({
    threadID: CONVERSATION_THREAD_ID,
    pickSessionID: (cause) =>
      cause.find((subject) => subject.type === SESSION_SUBJECT_TYPE)?.id ?? null,
    screenActorID: actors.screen.id,
    isSessionOpen: devices.isSessionOpen,
    isSessionLive: devices.isSessionLive,
    readDeviceName: devices.readDeviceName,
    readLastWriter: makeLastWriterRead({
      readRecord: assistant.threads.readRecord,
      readLastUserPost: assistant.conversation.readLastUserPost,
      readActionWork: ports.readActionWork,
    }),
    readCallSession: (wired) => calls.readCallSession(wired),
    library: imaging.library,
    readShortID: assistant.readShortID,
    drawing:
      parts.render === undefined
        ? null
        : {
            image: parts.render.image,
            clock: parts.clock,
            readPage: parts.readDrawingPage ?? (() => Promise.resolve(null)),
          },
    limits: {
      projectBytes: parts.projectsProjectBytes ?? WIDGET_FILE_LIMITS.projectBytes,
      totalBytes: parts.projectsTotalBytes ?? WIDGET_FILE_LIMITS.totalBytes,
    },
    packageRegistry: parts.screensPackageRegistry ?? PACKAGE_REGISTRY,
    scanText: secretsService.scanText,
  });

  const calls = buildNixieCalls({
    clock: parts.clock,
    log,
    ownerName: parts.ownerName ?? DEFAULT_OWNER_NAME,
    isOwner: (actor) => actor.id === actors.owner.id,
    readAgentSubject: (wired, call) => readCallAgent(assistant.agents, wired, call),
    openTools: assistant.agent.openTools,
    wordLateResult: assistant.agent.wordForUser,
    renderInstructions: assistant.readCallPrompt,
    readOpening: assistant.readCallOpening,
    liveToolResults: { binding: assistant.liveToolResults, scrubText: secretsService.scrubText },
    isSessionOpen: devices.isSessionOpen,
    countRingable: (wired) => notifications.countRingable(wired),
    ring: (wired, ring) => notifications.ring(wired, ring),
    readQuietEndMs: (wired) => notifications.readQuietEndMs(wired),
    onCallEnd: web.endTranscript,
    paid: spending.paidFor('calls.minute'),
  });

  const notifications = createNotifications({
    sources: [ruling.waiting, computer.waiting, vault.waiting],
    origin,
    readZone,
    batchSeconds: parts.noticeBatchSeconds ?? NOTICE_WAITS.batchSeconds,
    presenceSeconds: parts.noticePresenceSeconds ?? NOTICE_WAITS.presenceSeconds,
    pickSessionID: (cause) => cause.find((one) => one.type === SESSION_SUBJECT_TYPE)?.id ?? null,
    readLink: makeNoticeLinkRead(assistant.conversation.ordinary),
    isSessionLive: devices.isSessionLive,
    readLastShownAtMs: parts.readLastShownAtMs ?? (() => null),
    calls: { isLive: calls.isCallLive, isRinging: calls.isRinging, onRung: calls.noteRung },
  });

  const health = createHealth({
    checks: [
      ...(parts.checks ?? []),
      ...own.checks,
      assistant.agent.healthCheck,
      modelChoice.check,
      google.check,
      createWorkCheck(ports.readStatus),
    ],
    clock: parts.clock,
  });

  const logExport = createLogExport({
    ports: parts.logExport ?? null,
    canHoldSecret: (event) =>
      secretsService.canHoldSecret(event) ||
      vault.canHoldSecret(event) ||
      canHoldRegistration(event),
    toKeylessPayload: (event, payload) =>
      toKeylessCopyPayload(event, toKeylessPayload(event, payload)),
    scrubText: secretsService.scrubText,
  });

  return {
    ports,
    devices,
    secretsService,
    vault,
    log,
    files,
    search: searching,
    ruling,
    modelChoice,
    spending,
    calls,
    assistant,
    computer,
    wallet,
    screens,
    health,
    features: [
      ruling.feature,
      places.feature,
      texts.feature,
      modelChoice.withInspection(assistant.inspection),
      mcp.feature,
      spending.feature,
      recordings.feature,
      imaging.feature,
      web.feature,
      mail.feature,
      google.feature,
      logExport,
      health.feature,
      vault.feature,
      notifications.feature,
      computer.feature,
      wallet.feature,
      calls.feature,
      ...assistant.features,
      screens.feature,
    ] as const,
    services: [
      devices,
      ...own.services,
      searching,
      files,
      secretsService,
      assistant.threads,
      assistant.agent,
    ] as const,
  };
}

// The one service runs the sandboxes of the model, of its code, of the computer, of its scripts, of
// the previews and of the pages it reads, so all name one runtime.
function pickSandboxRuntime(
  parts: Pick<NixieParts, 'model' | 'code' | 'computer' | 'render' | 'scripts' | 'pages'>,
): NixieRuntime | null {
  const users = [
    parts.model?.sandboxes,
    parts.code,
    parts.computer,
    parts.render,
    parts.scripts,
    parts.pages,
  ];

  const named = users.flatMap((user) => (user === undefined ? [] : [user.runtime]));

  const runtimes = new Set(named);

  invariant(
    runtimes.size <= 1,
    'the model, its code, the computer, its scripts, the previews and its pages run on one sandbox runtime',
  );

  return named[0] ?? null;
}
