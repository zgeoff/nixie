import { agent, createModelWords } from '@heynixie/agent';
import type { AgentSurface, ChosenModel, Harness, ModelWait, ReadTriggers } from '@heynixie/agent';
import { createConversation } from '@heynixie/conversation';
import { createDevices } from '@heynixie/devices';
import { createHealth, createWorkCheck } from '@heynixie/health';
import type { HealthOptions } from '@heynixie/health';
import { createKernelPorts, defineCapabilities } from '@heynixie/kernel';
import type { HostPlan, IDSource, Log, OperationsOf } from '@heynixie/kernel';
import { scrubLog, toErrorFields } from '@heynixie/logger';
import type { Network } from '@heynixie/network';
import { sandboxes } from '@heynixie/sandboxes';
import type { SandboxesOptions } from '@heynixie/sandboxes';
import type { ScriptProcess } from '@heynixie/script-replay';
import { createExecuteSurface } from '@heynixie/script-surface';
import { search } from '@heynixie/search';
import type { KeywordIndex } from '@heynixie/search';
import { secrets, withSecrets } from '@heynixie/secrets';
import { threads } from '@heynixie/threads';
import { createTime } from '@heynixie/time';
import { timers } from '@heynixie/timers';
import { pick } from '@zgeoff/std';
import {
  AGENT_ID,
  APP_VERSION,
  CALLERS,
  LIMITS,
  OWNER_NAME,
  ROLES,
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

  // The store's index of words, which the threads' search opens as the host starts.
  readonly openKeywordIndex: () => KeywordIndex;

  // Each secret of the host itself, such as the root key, for the secrets service to scrub.
  readonly mountedSecrets: ReadonlySet<string>;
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
    capability: ports.capability,
    worker: actors.assistant.id,
    isUserMessage: (id) => id === actors.owner.id,
    operationsFor: (kind): readonly string[] => capabilities.forKind(kind),
    isKindNamed: (kind): boolean => capabilities.callers.some((caller) => caller === kind),
    wakeLimit: { times: WAKE_LIMIT },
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

  // One agent works in every thread, and no request can name another or another model.
  const chatting = createConversation({
    ordinary: {
      isUser: (id) => id === actors.owner.id,
      readAgentID: (_wired, actorID) => {
        const agentID = actorID === actors.assistant.id ? AGENT_ID : null;

        return Promise.resolve(agentID);
      },
      readAgentName: (_wired, agentID) => {
        const name = agentID === AGENT_ID ? ROLES.assistant : null;

        return Promise.resolve(name);
      },
      resolveAgent: (_wired, choice) => {
        const isKnown = (choice.agentID ?? AGENT_ID) === AGENT_ID && choice.model === undefined;
        const chosen = isKnown ? { agentID: AGENT_ID } : null;

        return Promise.resolve(chosen);
      },
      scrubText: secretsService.scrubText,

      // Only an agent's post can reach nobody, and no agent posts to a thread here.
      giveWithoutRecipients: () => Promise.resolve(null),
      stopMembershipTriggers: (wired, participant) =>
        threading.stopTriggersForInbox(wired, participant.inboxID),
      readMembershipTriggers: (wired, participant) =>
        threading.readInboxTriggers(wired, participant.inboxID),
    },
    readPrompt: () => Promise.resolve({ system: SYSTEM_PROMPT }),
    ownerName: OWNER_NAME,
    readZone,
    wordForUser: (wired, message, inboxID): Promise<string | null> =>
      running.wordForUser(wired, message, inboxID),
    readToolUses: (wired, query) => running.readToolUses(wired, query),
  });

  // The time triggers, which bring the assistant back at a time or on a schedule.
  const telling = createTime({ readZone, readZoneSource: threading.readZoneSource });
  const readTriggers: ReadTriggers = (wired, threadID) => threading.readTriggers(wired, threadID);

  const execute = createExecuteSurface({
    process: options.model?.scripts ?? null,
    words,
    ownerName: OWNER_NAME,
    readZone,
    clock: options.clock,
    listHiddenOperations: () => [],
    abilities: { 'threads.wait': 'set a trigger for later' },
    triggers: readTriggers,
    log,
  });

  const running = agent.create({
    harness: options.model?.harness ?? null,
    model: { readModel: () => Promise.resolve(options.model?.chosen ?? NO_MODEL) },
    scrubber: secretsService,
    readContext: () => Promise.resolve([]),
    words,
    ownerName: OWNER_NAME,

    // Its operations are few, so the model has them all from the start.
    startsLoaded: 'all',
    surfaces: listSurfaces(execute),
    triggers: readTriggers,
    appVersion: APP_VERSION,
    outage: null,
  });

  const health = createHealth({
    checks: [
      ...options.checks,
      ...boxes.map((box) => box.healthCheck),

      // It serves no page of a thread, so a turn's issue opens the health page.
      running.healthCheck,
      createWorkCheck(ports.readStatus),
    ],
    clock: options.clock,
  });

  // The threads' search, on keywords alone.
  const searching = search.create({
    openKeywordIndex: options.openKeywordIndex,
    encoder: null,
    report: (failure) => {
      log('small.search_failed', { ...failure }, 'warn');
    },
  });

  // What one agent needs. It leaves out the schedules, and what joins or picks agents.
  const conversation = {
    ...chatting.feature,
    operations: pick(chatting.feature.operations, [
      'conversation.create-thread',
      'conversation.send',
      'conversation.read-thread',
      'conversation.list',
      'conversation.forget',
      'conversation.retry',
      'conversation.start-fresh',
      'conversation.stop',
    ]),
  };

  const features = [
    conversation,
    telling.feature,
    execute.feature,
    health.feature,
    buildParcels(),
  ] as const;

  const services = [
    devices,
    secretsService,
    timing,
    threading,
    running,
    searching,
    ...boxes,
  ] as const;

  // A missing or unknown row is a type error. A trigger has a row too.
  const capabilities = defineCapabilities<
    OperationsOf<typeof features, typeof services> &
      Readonly<Record<'conversation.quiet' | 'health.issue' | 'time.at' | 'time.repeats', unknown>>
  >(features)(CALLERS);

  const runsFreely = new Set([actors.owner.id, actors.host.id, actors['sign-in'].id]);

  const plan: HostPlan<typeof features, typeof services> = {
    features,
    services,
    capabilities,
    policy: chatting.guardPolicy((_wired, input) => Promise.resolve(decide(input, runsFreely))),
    authority: {
      questionAccess: (id) => (id === actors.owner.id ? 'answer' : 'hidden'),
      coversContact: (id, _action, work) => work === undefined && id === actors.owner.id,
    },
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
    searching,
    health,
    log,
  };
}
