import { agent, createModelWords } from '@heynixie/agent';
import type { AgentSurface, ChosenModel, Harness, ModelWait, ReadTriggers } from '@heynixie/agent';
import { createBackups } from '@heynixie/backups';
import type { BackupSource } from '@heynixie/backups';
import { CONVERSATION_THREAD_ID, createConversation } from '@heynixie/conversation';
import { createDevices } from '@heynixie/devices';
import { createHealth, createWorkCheck } from '@heynixie/health';
import type { HealthOptions } from '@heynixie/health';
import { createKernelPorts, defineCapabilities } from '@heynixie/kernel';
import type { HostPlan, IDSource, Log, OperationsOf } from '@heynixie/kernel';
import { scrubLog, toErrorFields } from '@heynixie/logger';
import type { Network } from '@heynixie/network';
import { DEFAULT_MIN_GAP_MINUTES, createReminders } from '@heynixie/reminders';
import { sandboxes } from '@heynixie/sandboxes';
import type { SandboxesOptions } from '@heynixie/sandboxes';
import type { ScriptProcess } from '@heynixie/script-replay';
import { createExecuteSurface } from '@heynixie/script-surface';
import { secrets, withSecrets } from '@heynixie/secrets';
import { threads } from '@heynixie/threads';
import { timers } from '@heynixie/timers';
import {
  AGENT_ID,
  APP_VERSION,
  CALLERS,
  LIMITS,
  OWNER_NAME,
  SYSTEM_PROMPT,
  WAKE_LIMIT,
  WEB_TRANSPORT,
} from './constants.ts';
import { decide } from './decide.ts';
import { buildParcels } from './parcels/build-parcels.ts';
import { refuseFiles } from './refuse-files.ts';
import type { Actors, SmallExecute } from './types.ts';

// The one model that the assistant runs on, and where its requests and its scripts run.
export interface SmallModel {
  readonly chosen: ChosenModel<unknown>;
  readonly harness: Harness<unknown>;

  readonly runtime: SandboxesOptions['runtime'];
  readonly scripts: ScriptProcess;
}

export interface SmallOptions extends HealthOptions {
  readonly ids: Pick<IDSource, 'uuid'>;
  readonly log: Log;

  // Where your browser opens it, or null when it serves none.
  readonly origin: string | null;

  // The IANA zone that times are in until a message of yours carries one.
  readonly homeZone: string;

  // null leaves each turn waiting for a model.
  readonly model: SmallModel | null;

  // The one way out. null reaches nothing.
  readonly network: Network | null;

  // Each secret of the host itself, such as the root key, for the secrets service to scrub.
  readonly mountedSecrets: ReadonlySet<string>;

  // null turns backups off.
  readonly backups: BackupSource | null;
}

const NO_MODEL: ModelWait = {
  kind: 'model',
  provider: null,
  text: 'This nixie was started with no model.',
};

// The small distribution, from top to bottom. An install and a start both call it.
export function buildSmall(
  actors: Actors,
  options: SmallOptions,
  listSurfaces: (execute: SmallExecute) => readonly AgentSurface[],
) {
  const ports = createKernelPorts();

  const devices = createDevices({
    sessionKinds: [{ name: 'app', actor: actors.owner, hasFeed: true }],
    origin: options.origin,
    transport: WEB_TRANSPORT,
  });

  const secretsService = secrets.create({ alsoKnown: options.mountedSecrets });
  const log = scrubLog(options.log, secretsService.scrubText);

  // Only a model and its scripts run in a sandbox.
  const boxes =
    options.model === null
      ? []
      : [
          sandboxes.create({
            runtime: options.model.runtime,
            onFailure: (failure) => {
              const { error, ...known } = failure;

              log('small.sandbox_failed', { ...known, ...toErrorFields(error) }, 'warn');
            },
          }),
        ];

  const threading = threads.create({
    actorID: actors.assistant.id,
    userID: actors.owner.id,
    operationsFor: (kind): readonly string[] => capabilities.forKind(kind),
    isKindNamed: (kind): boolean => capabilities.callers.some((caller) => caller === kind),
    wakeLimit: { times: WAKE_LIMIT, tells: CONVERSATION_THREAD_ID },
    homeZone: options.homeZone,
    wordRecent: (wired, recent, threadID): Promise<string | null> =>
      running.wordMessage(wired, recent, threadID),

    // It keeps no files, and says so to whoever sends one.
    giveFiles: (_wired, request) => Promise.resolve(refuseFiles(request)),
  });

  const readZone = threading.readZone;
  const timing = timers.create({ readZone });

  // It keeps no files, so a file in a message shows by its ID alone.
  const words = createModelWords({ readZone, files: null });

  const chatting = createConversation({
    readAgentID: () => Promise.resolve(AGENT_ID),

    // It has the main chat alone, which runs one turn at a time.
    slots: 1,
    userIDs: [actors.owner.id, actors.host.id],
    renderSystem: () => Promise.resolve(SYSTEM_PROMPT),
    ownerName: OWNER_NAME,
    readZone,
    wordForUser: (wired, message): Promise<string | null> =>
      running.wordForUser(wired, message, CONVERSATION_THREAD_ID),
    readToolUses: (wired, query) => running.readToolUses(wired, query),
  });

  const reminding = createReminders({
    threadID: CONVERSATION_THREAD_ID,
    readZone,
    minGapMinutes: DEFAULT_MIN_GAP_MINUTES,
  });

  const readTriggers: ReadTriggers = (wired, threadID) => threading.readTriggers(wired, threadID);

  const execute = createExecuteSurface({
    process: options.model?.scripts ?? null,
    words,
    ownerName: OWNER_NAME,
    readZone,
    clock: options.clock,
    listHiddenOperations: () => [],
    abilities: { 'reminders.set': 'schedule reminders' },
    triggers: readTriggers,
    log,
  });

  const running = agent.create({
    harness: options.model?.harness ?? null,
    model: { readModel: () => Promise.resolve(options.model?.chosen ?? NO_MODEL) },
    scrubber: secretsService,
    watchedThreadID: CONVERSATION_THREAD_ID,
    readContext: () => Promise.resolve([]),
    words,
    ownerName: OWNER_NAME,

    // Its operations are few, so the model has them all from the start.
    startsLoaded: 'all',
    surfaces: listSurfaces(execute),
    readThreadNames: () => Promise.resolve({ other: 'the conversation' }),
    triggers: readTriggers,
    appVersion: APP_VERSION,
    outage: null,
  });

  const backups = createBackups({
    source: options.backups,
    clock: options.clock,
    listKeptFiles: null,
    readZone,
  });

  const health = createHealth({
    checks: [
      ...options.checks,
      ...boxes.map((box) => box.healthCheck),
      backups.check,
      createWorkCheck(ports.readStatus),
    ],
    clock: options.clock,
  });

  const features = [
    chatting.feature,
    reminding.feature,
    backups.feature,
    execute.feature,
    health.feature,
    buildParcels(),
  ] as const;

  const services = [devices, secretsService, timing, threading, running, ...boxes] as const;

  // A missing or unknown row is a type error.
  const capabilities = defineCapabilities<
    OperationsOf<typeof features, typeof services> & Readonly<Record<'conversation.quiet', unknown>>
  >(features)(CALLERS);

  const runsFreely = new Set([actors.owner.id, actors.host.id, actors['sign-in'].id]);

  const plan: HostPlan<typeof features, typeof services> = {
    features,
    services,
    capabilities,
    policy: chatting.guardPolicy((_wired, input) => Promise.resolve(decide(input, runsFreely))),
    yourActorID: actors.owner.id,
    whenUnknown: { read: 'fail', change: 'ask' },
    outbox: threading.outbox,
    scrubText: secretsService.scrubText,
    scrubPayload: secretsService.scrubPayload,
    log,
    ports,
    ...(options.network === null
      ? {}
      : { network: withSecrets(options.network, secretsService.unsealing) }),
    ...LIMITS,
  };

  return {
    plan,
    capabilities,
    devices,
    timing,
    threading,
    running,
    health,
    log,
    openConversation: chatting.open,
  };
}
