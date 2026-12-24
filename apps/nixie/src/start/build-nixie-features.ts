import type { Harness } from '@heynixie/agent';
import { createBackups } from '@heynixie/backups';
import type { BackupSource } from '@heynixie/backups';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { SESSION_SUBJECT_TYPE, createDevices } from '@heynixie/devices';
import { toKeylessPayload } from '@heynixie/files';
import type { FileStorage } from '@heynixie/files';
import { createHealth, createWorkCheck } from '@heynixie/health';
import { buildSignInReturnURL } from '@heynixie/http-surface';
import { createKernelPorts } from '@heynixie/kernel';
import type { Feature, HealthCheck, Log, OperationsOf, WiredReadPort } from '@heynixie/kernel';
import { createLogExport } from '@heynixie/log-export';
import type { LogExportPorts } from '@heynixie/log-export';
import { scrubLog } from '@heynixie/logger';
import type { ProviderProfile } from '@heynixie/model-provider';
import type { ModelsOptions } from '@heynixie/models';
import { createRules } from '@heynixie/rules';
import type { GuestProxies, PersistentKind } from '@heynixie/sandboxes';
import type { Encoder } from '@heynixie/search';
import { secrets } from '@heynixie/secrets';
import type { SecretsService } from '@heynixie/secrets';
import type { TaskGrant } from '@heynixie/tasks';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { buildNixieFiles } from '../files/build-nixie-files.ts';
import { buildNixieAssistantFeatures } from '../loop/build-nixie-assistant-features.ts';
import type { NixieAssistantOptions, ZoneReads } from '../loop/build-nixie-assistant-features.ts';
import { buildNixieAssistant } from '../loop/build-nixie-assistant.ts';
import { makeGuestScan } from '../sandboxes/make-guest-scan.ts';
import type { NixieRuntime } from '../types.ts';
import { buildNixieCapabilities } from './build-nixie-capabilities.ts';
import type { NixieCapabilities } from './build-nixie-capabilities.ts';
import { buildNixieConsent } from './build-nixie-consent.ts';
import { buildNixieModels } from './build-nixie-models.ts';
import { buildNixieSearch } from './build-nixie-search.ts';
import { buildNixieServices } from './build-nixie-services.ts';
import {
  MAX_MANDATE_HOURS,
  READER_KIND,
  SUGGEST_RULES,
  TASKS_FEATURE,
  WEB_TRANSPORT,
} from './constants.ts';
import { listSessionKinds } from './list-session-kinds.ts';
import { makeFenceSource } from './make-fence-source.ts';
import { makeSandboxLog } from './make-sandbox-log.ts';
import { systemIDs } from './system-ids.ts';
import type { Actors, UntypedFeature } from './types.ts';

// How a request to a model goes out, and what the deployment sets up until the user chooses a model.
export interface NixieModelDeps extends Partial<ModelsOptions<ProviderProfile>> {
  readonly harness: Harness<ProviderProfile>;

  // The sandboxes the harness sends from. Left out for a harness that opens none.
  readonly sandboxes?: { readonly kind: PersistentKind; readonly runtime: NixieRuntime };
}

type ReadTaskGrant = WiredReadPort<[taskID: string], TaskGrant | null>;

export interface NixieFeatureOptions extends Omit<
  NixieAssistantOptions,
  'model' | 'prices' | 'readDeviceName'
> {
  // null runs no turn, as install and import need.
  readonly model: NixieModelDeps | null;

  // What search encodes meaning with. null runs search on keywords alone, as install and import
  // need.
  readonly encoder: Encoder | null;

  // Where the files' sealed bytes go. null for a plan that is only listed, which keeps none.
  readonly fileStorage: FileStorage | null;

  // What a sandbox on the public web leaves through. null for install and a plan that is only listed,
  // which open no sandbox.
  readonly guestProxies: GuestProxies | null;

  // Each secret the start read from a mounted file, which grows when it reads another.
  readonly mountedSecrets: ReadonlySet<string>;

  // The address that browsers reach nixie at. null for install and a plan that serves none.
  readonly origin: string | null;

  // The SHA-256 of each token that may read the conversation and the tasks, and do nothing else.
  readonly readerTokenDigests: readonly string[];

  // The reader of the whole log, and what writes an export's file. null for install and a plan that
  // is only listed, which export nothing.
  readonly logExport: LogExportPorts | null;

  // Where each line goes, before the vault cuts the secrets it knows.
  readonly log: Log;

  // What backups reach the store and the disk through. null turns them off, as on install and in a
  // plan that is only listed.
  readonly backups: BackupSource | null;

  // The health of what the start opened. None on install and on a plan that is only listed.
  readonly checks: readonly HealthCheck[];
}

export type NixieFeatureParts = ReturnType<typeof buildNixieFeatureParts>;

export interface NixieTables {
  // What each caller reaches now.
  readonly capabilities: NixieCapabilities;

  // The same with a code runner set, whose tasks column is every tool a task may be given.
  readonly grantable: NixieCapabilities;

  // The features the table was built over.
  readonly features: readonly Feature[];

  // Each feature's operations as it declares them, which name their own tools.
  readonly operations: Feature['operations'];
}

type NixieAssistant = ReturnType<typeof buildNixieAssistant>;

// The distribution's own features, then any whose operations the host's types don't name.
type PlanFeatures = readonly [
  ...NixieFeatureParts['features'],
  NixieAssistant['tasks'],
  ...UntypedFeature[],
];

// Every operation the standard distribution installs, which the capabilities table has a row for.
// It reads the features before the table and what the assistant wires after it, so the table's type
// never depends on the table.
export type NixieOperations = OperationsOf<
  readonly [...NixieFeatureParts['features'], NixieAssistant['tasks']],
  readonly [
    NixieFeatureParts['signedIn'],
    ...ReturnType<typeof buildNixieServices>['services'],
    NixieFeatureParts['files'],
    NixieFeatureParts['vault'],
    NixieAssistant['threads'],
    NixieAssistant['agent'],
  ]
>;

// With no model, each turn waits for one, and every feature's tables and operations are still there.
// Search runs on keywords alone, since nothing runs a turn to search.
const NO_MODEL: NixieFeatureOptions = {
  homeZone: 'UTC',
  ownerName: null,
  model: null,
  encoder: null,
  wakeAfterMs: null,
  codeRunner: null,
  clock: systemClock,
  newFence: makeFenceSource(systemIDs),
  outage: null,
  fileStorage: null,
  guestProxies: null,
  mountedSecrets: new Set(),
  origin: null,
  readerTokenDigests: [],
  logExport: null,
  log: () => {},
  backups: null,
  checks: [],
};

// The features, services and capabilities table the standard distribution installs, built fresh
// for each host. Start and the migration snapshot both read these lists, so revisions.txt names
// every migration a start applies.
export function buildNixieFeatures(actors: Actors, given?: NixieFeatureOptions) {
  const options = given ?? NO_MODEL;
  const parts = buildNixieFeatureParts(actors, options);

  return assembleNixieFeatures(actors, parts, buildNixieTables(parts.features, options), options);
}

export function buildNixieTables(
  features: readonly Feature[],
  options: Pick<NixieFeatureOptions, 'codeRunner'>,
): NixieTables {
  return {
    capabilities: buildNixieCapabilities({ hasCode: options.codeRunner !== null, features }),
    grantable: buildNixieCapabilities({ hasCode: true, features }),
    features,
    operations: Object.fromEntries(
      features.flatMap((feature) => Object.entries(feature.operations)),
    ),
  };
}

// The rest of the plan's features and services, wired to the tables.
export function assembleNixieFeatures(
  actors: Actors,
  parts: NixieFeatureParts,
  tables: NixieTables,
  options: NixieFeatureOptions,
) {
  const capabilities = tables.capabilities;
  const searching = buildNixieSearch(options.encoder, options.ownerName, parts.log);

  const assistantOptions = {
    ...options,
    model:
      options.model === null
        ? null
        : {
            readModel: parts.modelChoice.readModel,
            noteRequestEnded: parts.modelChoice.noteRequestEnded,
            harness: options.model.harness,
            guest: options.model.sandboxes?.kind ?? null,
            readHost: parts.own.readHost,
          },
    prices: parts.modelChoice,
    readDeviceName: parts.signedIn.readDeviceName,
  };

  const assistant = buildNixieAssistant(
    actors,
    { assistant: parts.assistant, files: parts.files, rules: parts.ruling },
    {
      forKind: capabilities.forKind,
      isKindNamed: (kind) => capabilities.callers.includes(kind),
      grantable: tables.grantable.forKind(TASKS_FEATURE),
      operations: tables.operations,
      features: tables.features,
    },
    assistantOptions,
  );

  parts.bindTaskGrant(assistant.readTaskGrant);
  parts.bindZones(assistant.threads);

  const features: PlanFeatures = [...parts.features, assistant.tasks];

  return {
    you: actors.owner.id,
    ruling: parts.ruling,
    signedIn: parts.signedIn,
    modelChoice: parts.modelChoice,
    assistant,
    capabilities,
    features,
    files: parts.files,
    vault: parts.vault,
    log: parts.log,
    ports: parts.ports,
    health: parts.health,
    search: searching,
    services: [
      parts.signedIn,
      ...parts.own.services,
      searching,
      parts.files,
      parts.vault,
      assistant.threads,
      assistant.agent,
    ] as const,
  };
}

// The one service runs the sandboxes of the model and of its code, so both name one runtime.
function pickSandboxRuntime(
  options: Pick<NixieFeatureOptions, 'model' | 'codeRunner'>,
): NixieRuntime | null {
  const forModel = options.model?.sandboxes?.runtime ?? null;
  const forCode = options.codeRunner?.runtime ?? null;

  invariant(
    forModel === null || forCode === null || forModel === forCode,
    'the model and its code run on one sandbox runtime',
  );

  return forModel ?? forCode;
}

// The features that the capabilities table types against, built before it.
export function buildNixieFeatureParts(actors: Actors, options: NixieFeatureOptions) {
  const ports = createKernelPorts();

  const held: { readTaskGrant: ReadTaskGrant; zones: ZoneReads | null } = {
    readTaskGrant: () => Promise.resolve(null),
    zones: null,
  };

  // The threads service reads the zone from your messages, and is built after what asks for it.
  const getZones = () => {
    invariant(held.zones !== null, 'the zone was read before the threads service was built');

    return held.zones;
  };

  const zones: ZoneReads = {
    readZone: (wired) => getZones().readZone(wired),
    readZoneSource: (wired) => getZones().readZoneSource(wired),
  };

  const signedIn = createDevices({
    sessionKinds: listSessionKinds(actors, options.readerTokenDigests.length > 0),
    fixedTokens: options.readerTokenDigests.map((digest) => ({
      sessionKind: READER_KIND,
      digest,
    })),
    origin: options.origin,
    transport: WEB_TRANSPORT,

    // Secrets reads a passkey through devices, so each takes the other's ports as it calls them.
    onPasskeyAdded: [(wired, added) => vault.handlePasskeyAdded(wired, added)],
    onPasskeyEnd: [(wired, passkeyID) => vault.handlePasskeyEnd(wired, passkeyID)],
    readPasskeyNeeds: (wired, passkeyID) => vault.readPasskeyNeeds(wired, passkeyID),
  });

  // The rules come before the capabilities table, and the tasks a card offers rules for after it.
  const ruling = createRules({
    maxMandateHours: MAX_MANDATE_HOURS,
    suggest: SUGGEST_RULES,
    news: { threadID: CONVERSATION_THREAD_ID },
    consent: buildNixieConsent(actors, {
      canTap: options.origin !== null,
      isPresent: signedIn.isPresent,
    }),
    readZone: zones.readZone,
    readTask: async (wired, taskID) => {
      const grant = await held.readTaskGrant(wired, taskID);

      return grant === null ? null : { ...grant, actorID: actors.assistant.id };
    },
  });

  const modelChoice = buildNixieModels(options.model);

  const vault: SecretsService = secrets.create({
    alsoKnown: options.mountedSecrets,
    locks: {
      isPasskeyLive: signedIn.isPasskeyLive,
      readAskedAction: ports.readAskedAction,
      readActionWork: ports.readActionWork,
    },
    browsers: {
      isSessionOpen: signedIn.isSessionOpen,
      sessionType: SESSION_SUBJECT_TYPE,
      returnURL: options.origin === null ? null : buildSignInReturnURL(options.origin),
    },
  });

  const files = buildNixieFiles(actors, options.fileStorage, vault.scrubBytes);
  const log = scrubLog(options.log, vault.scrubText);
  const sandboxLog = makeSandboxLog(log);

  const assistant = buildNixieAssistantFeatures(actors, {
    ...options,
    files,
    zones,
    readDeviceName: signedIn.readDeviceName,
    log,
    onCodeFailure: sandboxLog.logCodeFailure,
  });

  const backups = createBackups({
    source: options.backups,
    clock: options.clock,

    // Files in the store are in every copy of it.
    listKeptFiles: options.fileStorage?.isInStore === false ? files.listKept : null,
  });

  const own = buildNixieServices(zones.readZone, {
    runtime: pickSandboxRuntime(options),
    guestProxies: options.guestProxies,
    scan: makeGuestScan(vault.scanText),
    onFailure: sandboxLog.logSandboxFailure,
  });

  const health = createHealth({
    checks: [
      ...options.checks,
      ...own.checks,
      backups.check,
      assistant.turnsCheck,
      modelChoice.check,
      createWorkCheck(ports.readStatus),
    ],
    clock: options.clock,
  });

  const logExport = createLogExport({
    ports: options.logExport,
    canHoldSecret: vault.canHoldSecret,
    toKeylessPayload,
    scrubText: vault.scrubText,
  });

  return {
    ruling,
    signedIn,
    modelChoice,
    files,
    vault,
    log,
    ports,
    health,
    own,
    assistant,

    // What the rules read a task from, bound once the tasks feature is built.
    bindTaskGrant: (readTaskGrant: ReadTaskGrant) => {
      held.readTaskGrant = readTaskGrant;
    },

    // Where every feature reads the zone from, bound once the threads service is built.
    bindZones: (threading: ZoneReads) => {
      held.zones = threading;
    },
    features: [
      ruling.feature,
      modelChoice.feature,
      logExport,
      health.feature,
      backups.feature,
      ...assistant.features,
    ] as const,
  };
}
