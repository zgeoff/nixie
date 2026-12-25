import { createBackups } from '@heynixie/backups';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { SESSION_SUBJECT_TYPE, createDevices } from '@heynixie/devices';
import { toKeylessPayload } from '@heynixie/files';
import { createHealth, createWorkCheck } from '@heynixie/health';
import { buildSignInReturnURL } from '@heynixie/http-surface';
import { createKernelPorts } from '@heynixie/kernel';
import type { OperationsOf, WiredRead } from '@heynixie/kernel';
import { createLogExport } from '@heynixie/log-export';
import { scrubLog } from '@heynixie/logger';
import { createMCP } from '@heynixie/mcp';
import { createRequestCopies, toKeylessCopyPayload } from '@heynixie/models';
import { canHoldRegistration, createNotifications } from '@heynixie/notifications';
import { createRules } from '@heynixie/rules';
import type { RuledTask } from '@heynixie/rules';
import { createKagiSearch } from '@heynixie/search-kagi';
import { secrets } from '@heynixie/secrets';
import type { SecretsService } from '@heynixie/secrets';
import { createSpending } from '@heynixie/spending';
import { createVault } from '@heynixie/vault';
import type { Vault } from '@heynixie/vault';
import invariant from 'tiny-invariant';
import { buildNixieFiles } from '../files/build-nixie-files.ts';
import { buildNixieAssistant } from '../loop/build-nixie-assistant.ts';
import type { NixieAssistantNeeds, NixieReach } from '../loop/build-nixie-assistant.ts';
import { buildNixiePlaces } from '../places/build-nixie-places.ts';
import { makeGuestScan } from '../sandboxes/make-guest-scan.ts';
import type { NixieRuntime } from '../types.ts';
import { buildNixieWeb } from '../web-pages/build-nixie-web.ts';
import { buildNixieConsent } from './build-nixie-consent.ts';
import { buildNixieImages } from './build-nixie-images.ts';
import { buildNixieModels } from './build-nixie-models.ts';
import { buildNixieRecordings } from './build-nixie-recordings.ts';
import { buildNixieSearch } from './build-nixie-search.ts';
import { buildNixieServices } from './build-nixie-services.ts';
import { buildNixieTexts } from './build-nixie-texts.ts';
import {
  MAX_MANDATE_HOURS,
  PAID_TOOLS,
  READER_KIND,
  REQUEST_COPY_BYTES,
  REQUEST_COPY_DAYS,
  SUGGEST_RULES,
  WEB_TRANSPORT,
} from './constants.ts';
import { listSessionKinds } from './list-session-kinds.ts';
import { makeSandboxLog } from './make-sandbox-log.ts';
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

  const signedIn = createDevices({
    sessionKinds: listSessionKinds(actors, readerTokenDigests.length > 0),
    fixedTokens: readerTokenDigests.map((digest) => ({ sessionKind: READER_KIND, digest })),
    origin,
    transport: WEB_TRANSPORT,

    onSessionEnd: [(wired, sessionID) => notifications.handleSessionEnd(wired, sessionID)],

    // The vault reads a passkey through devices, so each takes the other's ports as it calls them.
    passkeyHooks: {
      onAdded: (wired, added) => vault.passkeyHooks.onAdded(wired, added),
      onEnd: (wired, passkeyID) => vault.passkeyHooks.onEnd(wired, passkeyID),
      readNeeds: (wired, passkeyID) => vault.passkeyHooks.readNeeds(wired, passkeyID),
    },
  });

  const vault: Vault = createVault({
    clock: parts.clock,
    isPasskeyLive: signedIn.isPasskeyLive,
    hasPasskeyEnded: signedIn.hasPasskeyEnded,
    readAskedAction: ports.readAskedAction,
    readActionWork: ports.readActionWork,
  });

  const secretsService: SecretsService = secrets.create({
    alsoKnown: parts.mountedSecrets ?? new Set(),
    keyHolder: vault.keyHolder,
    browsers: {
      isSessionOpen: signedIn.isSessionOpen,
      sessionType: SESSION_SUBJECT_TYPE,
      returnURL,
    },
  });

  const log = scrubLog(parts.log, secretsService.scrubText);
  const sandboxLog = makeSandboxLog(log);

  const files = buildNixieFiles(actors, parts.fileStorage ?? null, secretsService.scrubBytes, {
    isListening: (wired) => recordings.isListening(wired),
  });

  // The threads service reads the zone from your messages.
  const readZone = (wired: WiredRead): Promise<string> => assistant.threads.readZone(wired);

  const own = buildNixieServices(readZone, {
    runtime: pickSandboxRuntime(parts),
    guestProxies: parts.guestProxies ?? null,
    scan: makeGuestScan(secretsService.scanText),
    onFailure: sandboxLog.logSandboxFailure,
  });

  const searching = buildNixieSearch(parts.encoder ?? null, parts.ownerName ?? null, log);
  const texts = buildNixieTexts();
  const places = buildNixiePlaces(actors, [texts.readOwnPlaces]);

  const ruling = createRules({
    maxMandateHours: MAX_MANDATE_HOURS,
    placeLists: places.lists,
    cardOffers: places.readOffers,
    suggest: SUGGEST_RULES,
    news: { threadID: CONVERSATION_THREAD_ID },

    // A card about a push would otherwise send the next push.
    waiting: { readQuestions: ports.readWaitingQuestions, leavesOut: ['notifications.push'] },
    consent: buildNixieConsent(actors, {
      canTap: origin !== null,
      isPresent: signedIn.isPresent,
    }),
    readZone,
    readTask: async (wired, taskID): Promise<RuledTask | null> => {
      const grant = await assistant.readTaskGrant(wired, taskID);

      return grant === null ? null : { ...grant, actorID: actors.assistant.id };
    },
  });

  const requestCopies =
    parts.requestCopyStorage === undefined
      ? null
      : createRequestCopies({
          storage: parts.requestCopyStorage,
          days: REQUEST_COPY_DAYS,
          bytes: REQUEST_COPY_BYTES,
          scrubText: secretsService.scrubText,
        });

  const modelChoice = buildNixieModels(parts.model ?? null, requestCopies);

  const mcp = createMCP({
    usableBy: ['you', 'conversation', 'tasks'],
    clock: parts.clock,
    news: { threadID: CONVERSATION_THREAD_ID },
    returnURL,
  });

  const spending = createSpending({
    allowances: PAID_TOOLS,
    findPrice: modelChoice.findPrice,
    readZone,
  });

  const recordings = buildNixieRecordings(parts.clock, {
    paid: spending.paidFor('recordings.ask'),
    readZone,
  });

  const assistant = buildNixieAssistant(actors, parts, {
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
    readDeviceName: signedIn.readDeviceName,
    readWaitingQuestions: ports.readWaitingQuestions,
    readActionWork: ports.readActionWork,
    readSandboxHost: own.readHost,
    log,
    onCodeFailure: sandboxLog.logCodeFailure,
    reach,
    listSurfaces,
  });

  const web = buildNixieWeb(parts, {
    search: createKagiSearch(),
    secretsService,
    paid: spending.paidFor('web.search'),
    threads: assistant.threads,
    agent: assistant.agent,
  });

  const imaging = buildNixieImages({
    isOwner: assistant.isOwner,
    isDrawnByCode: assistant.isDrawnByCode,
    paid: spending.paidFor('images.draw'),
    clock: parts.clock,
  });

  const backups = createBackups({
    source: parts.backups ?? null,
    clock: parts.clock,

    // Files in the store are in every copy of it.
    listKeptFiles: parts.fileStorage?.isInStore === false ? files.listKept : null,
  });

  // Each source adds itself here, with the page where the user deals with it.
  const notifications = createNotifications({
    sources: [
      { label: 'Approvals', page: '/approvals', ...ruling.waiting },
      { label: 'Models', page: '/models', ...modelChoice.readWaiting },
    ],
    origin,
    readZone,
    pickSessionID: (cause) => cause.find((one) => one.type === SESSION_SUBJECT_TYPE)?.id ?? null,
    isSessionLive: signedIn.isSessionLive,
    hasLock: signedIn.hasLock,
    readLastShownAtMs: () => parts.live?.readLastShownAtMs() ?? null,
  });

  const health = createHealth({
    checks: [
      ...(parts.checks ?? []),
      ...own.checks,
      backups.check,
      assistant.agent.healthCheck,
      modelChoice.check,
      assistant.instructions.healthCheck,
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
    signedIn,
    secretsService,
    vault,
    log,
    files,
    search: searching,
    ruling,
    modelChoice,
    spending,
    assistant,
    health,
    features: [
      ruling.feature,
      places.feature,
      texts.feature,
      modelChoice.feature,
      mcp.feature,
      spending.feature,
      web.feature,
      recordings.feature,
      imaging.feature,
      logExport,
      health.feature,
      backups.feature,
      vault.feature,
      notifications.feature,
      ...assistant.features,
    ] as const,
    services: [
      signedIn,
      ...own.services,
      searching,
      files,
      secretsService,
      assistant.threads,
      assistant.agent,
    ] as const,
  };
}

// The one service runs the sandboxes of the model, of its code, of its scripts and of the pages it
// reads, so all name one runtime.
function pickSandboxRuntime(
  parts: Pick<NixieParts, 'model' | 'code' | 'scripts' | 'pages'>,
): NixieRuntime | null {
  const named = [parts.model?.sandboxes, parts.code, parts.scripts, parts.pages].flatMap((user) =>
    user === undefined ? [] : [user.runtime],
  );

  const runtimes = new Set(named);

  invariant(
    runtimes.size <= 1,
    'the model, its code, its scripts and its pages run on one sandbox runtime',
  );

  return named[0] ?? null;
}
