import type { WirePreview } from '@heynixie/contract';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { SESSION_SUBJECT_TYPE, endRestoredSessions } from '@heynixie/devices';
import type { DevicesService } from '@heynixie/devices';
import { createStoreStorage } from '@heynixie/files';
import type { FilesWeb } from '@heynixie/files';
import type { Health } from '@heynixie/health';
import type {
  Caller,
  DownloadPort,
  FinishSignIn,
  HTTPTransportOptions,
  OpenCapability,
  TapKeysPort,
} from '@heynixie/http-surface';
import type {
  Capability,
  Host,
  KeyRing,
  Log,
  OpenedInstallation,
  SubjectRef,
  UntypedCapability,
} from '@heynixie/kernel';
import { listOperations, openInstallation, startHost } from '@heynixie/kernel';
import type { LogExportPorts } from '@heynixie/log-export';
import { openGuestProxies, openNetwork, resolveHostAddresses } from '@heynixie/network';
import type { Network } from '@heynixie/network';
import type { ServedScreens } from '@heynixie/screens';
import type { Store } from '@heynixie/storage';
import { toSettledResult } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { readAgentsInstalled } from '../agents/read-agents-installed.ts';
import { logPromptsWithoutSafety } from '../loop/log-prompts-without-safety.ts';
import { logUnusedPrompts } from '../loop/log-unused-prompts.ts';
import { readNeedsThreadUpgrade } from '../upgrade/read-needs-thread-upgrade.ts';
import { readThreadUpgradeReadiness } from '../upgrade/read-thread-upgrade-readiness.ts';
import type { Nixie } from './assemble-nixie.ts';
import type { NixieOperations } from './build-nixie-features.ts';
import { buildNixie } from './build-nixie.ts';
import { buildStoppableNetwork } from './build-stoppable-network.ts';
import {
  APP_KIND,
  LONG_QUESTION_OPERATIONS,
  NIXIE_ROLES,
  NIXIE_STOP_TIMEOUT_MS,
  SCREEN_KIND,
  WEB_TRANSPORT,
} from './constants.ts';
import type { HOST_ACTIONS } from './constants.ts';
import { findConsentIssue } from './find-consent-issue.ts';
import { pickNetworkSettings } from './pick-network-settings.ts';
import type { NetworkSettings } from './pick-network-settings.ts';
import { resolveHostStart } from './resolve-host-start.ts';
import type { Actors, NixieHostDeps, NixieParts, NixiePlanOptions, NixieRole } from './types.ts';

export type { NixieOperations } from './build-nixie-features.ts';

// The host commands' alone: the codes that sign a device in while nobody can, the end of every session,
// and the export of the log.
type HostCommandOperation = 'devices.issue-operator-code' | 'devices.sign-out-all' | 'log.export';

// A thread's own, and what only the host commands and sign-in reach.
type NotYoursOperation =
  | HostCommandOperation
  | 'devices.enrol'
  | 'calls.ring'
  | 'calls.brief'
  | 'calls.goodbye'
  | 'rules.suggest'
  | 'notifications.push'
  | 'kernel.withdraw';

export type { NixieHostDeps, NixiePlanOptions } from './types.ts';

export interface NixieHost {
  // The installation's own ID, which names what belongs to it outside the store, such as sandboxes.
  readonly installationID: string;
  readonly actors: Actors;
  readonly host: Host<NixieOperations>;

  // Yours, as a signed-in client reaches it. Your own reads through it are routine.
  readonly you: Capability<Omit<NixieOperations, NotYoursOperation>>;

  // The same, on one signed-in device, whose session each action names as its cause.
  readonly youOn: (sessionID: string) => NixieHost['you'];

  // What the web server serves each request with: yours on the session that sent it, a reader's own
  // reads, or sign-in alone before there is a session.
  readonly openCapability: OpenCapability;

  // The operations that the caller of a request can use now.
  readonly listOffered: HTTPTransportOptions['listOffered'];
  readonly devices: DevicesService;

  // What takes the key that goes with a tap.
  readonly tapKeys: TapKeysPort;

  // Finishes a sign-in to an outside service, for the session that started it.
  readonly finishSignIn: FinishSignIn;

  // The bytes of the files a client uploads and opens.
  readonly files: FilesWeb;

  // The live connections that a page of a feature opens, beside the screens': the sound of a call, then
  // the picture of the computer.
  readonly connections: HTTPTransportOptions['connections'];

  // The connection of each wall screen, and the pages in its frames.
  readonly screens: ServedScreens;

  // The address that browsers reach nixie at, or null for a nixie that serves none.
  readonly origin: string | null;

  // What else a client downloads, by the name its address has.
  readonly downloads: Readonly<Record<string, DownloadPort>>;

  // The previews that hold as a client connects: the conversation's open turn, then its wait for the
  // model, because the start of a turn ends a wait on the page.
  readonly readCurrentPreviews: () => Promise<readonly WirePreview[]>;

  // How nixie is, from memory: one word for a deployment, and each part for you.
  readonly health: Pick<Health, 'status' | 'readReport'>;

  // The host commands', which issue a sign-in code while nobody is signed in, sign every device out,
  // export the log, run the operations that a host command names.
  readonly hostCommands: Capability<
    Pick<NixieOperations, HostCommandOperation | (typeof HOST_ACTIONS)[number]>
  >;
  readonly stop: Host<NixieOperations>['stop'];

  // Cuts every secret the secrets service knows from each line.
  readonly log: Log;
}

export type OpenedHost =
  | { readonly kind: 'started'; readonly nixie: NixieHost }
  | { readonly kind: 'refused'; readonly reason: string; readonly detail: string };

// What opens the installation beside the host's clock and IDs.
export interface NixieOpening {
  readonly keyRing: KeyRing;

  // The root key in each form that a text writes it, which the secrets service scrubs.
  readonly rootKeyTexts: readonly string[];

  // What the export of the whole log reads and writes through. Left out, the export fails.
  readonly logExport?: LogExportPorts;
}

type ResolvedPlan =
  | {
      readonly kind: 'planned';
      readonly installation: OpenedInstallation<NixieRole>;
      readonly nixie: Nixie;
      readonly stopNetwork: () => void;
    }
  | { readonly kind: 'refused'; readonly reason: string; readonly detail: string };

// How a start opens the installation, makes the one way out of nixie, and builds the plan it runs.
export interface NixieWiring {
  readonly opening: NixieOpening;
  readonly openNetwork: (settings: NetworkSettings) => Network;
  readonly buildNixie: (actors: Actors, parts: NixieParts) => Nixie;
}

// Starts the standard distribution's host on a store that is open and locked.
export function openNixieHost(
  store: Store,
  opening: NixieOpening,
  options: NixiePlanOptions,
  deps: NixieHostDeps,
): Promise<OpenedHost> {
  return openWiredHost(
    store,
    { opening, openNetwork: deps.openNetwork ?? openPublicNetwork, buildNixie },
    options,
    deps,
  );
}

// The network that finds each address as the machine does.
export function openPublicNetwork(settings: NetworkSettings): Network {
  return openNetwork({ ...settings, resolveHost: resolveHostAddresses });
}

// Starts the host that the wiring describes. A refusal or a throw closes the store, which frees its
// writer lock.
export async function openWiredHost(
  store: Store,
  wiring: NixieWiring,
  options: NixiePlanOptions,
  deps: NixieHostDeps,
): Promise<OpenedHost> {
  let resolved: ResolvedPlan;

  try {
    resolved = await resolveNixiePlan(store, wiring, options, deps);
  } catch (error) {
    await store.close().catch(() => {});

    throw error;
  }

  if (resolved.kind === 'refused') {
    await store.close();

    return resolved;
  }

  return startNixie(resolved.installation, resolved.nixie, {
    ...deps,
    stopNetwork: resolved.stopNetwork,
  });
}

// Opens the installation and builds the plan the host starts from, before anything owns the store.
async function resolveNixiePlan(
  store: Store,
  wiring: NixieWiring,
  options: NixiePlanOptions,
  deps: NixieHostDeps,
): Promise<ResolvedPlan> {
  const { logExport, ...opening } = wiring.opening;

  const threadUpgrade = await store.withReadTransaction(readNeedsThreadUpgrade);

  if (threadUpgrade === 'convert') {
    const readiness = await store.withReadTransaction(readThreadUpgradeReadiness);

    if (readiness.kind === 'refused') {
      return {
        kind: readiness.kind,
        reason: readiness.reason,
        detail:
          readiness.reason === 'unsettled-work'
            ? `${readiness.detail} Pending approvals: ${readiness.pendingApprovals}. Running scripts: ${readiness.runningScripts}.`
            : readiness.detail,
      };
    }
  }

  const installation = await openInstallation(store, {
    ...opening,
    clock: deps.clock,
    ids: deps.ids,
    roles: NIXIE_ROLES,
  });

  if (installation.kind === 'refused') {
    return installation;
  }

  // Added to the caller's own set, which grows as the start reads more mounted files.
  const mountedSecrets = deps.mountedSecrets ?? new Set<string>();

  for (const text of opening.rootKeyTexts) {
    mountedSecrets.add(text);
  }

  const settings = deps.networkSettings ?? pickNetworkSettings({});

  const network = buildStoppableNetwork(
    wiring.openNetwork({
      ...settings,
      localOrigins: [...settings.localOrigins, ...(deps.toolServerOrigins ?? [])],
    }),
  );

  const nixie = wiring.buildNixie(installation.actors, {
    ...options,
    ...deps,
    threadUpgrade,
    mountedSecrets,
    fileStorage: deps.fileStorage ?? createStoreStorage(store),
    network: network.network,
    guestProxies: openGuestProxies({ ...settings, resolveHost: resolveHostAddresses }),
    ...(logExport === undefined ? {} : { logExport }),
  });

  const issue = findConsentIssue(
    LONG_QUESTION_OPERATIONS,
    listOperations(nixie.plan.features, nixie.plan.services).map((listed) => listed.operation),
  );

  if (issue !== null) {
    network.stop();

    return { kind: 'refused', reason: 'consent', detail: issue };
  }

  return { kind: 'planned', installation, nixie, stopNetwork: network.stop };
}

async function startNixie(
  installation: OpenedInstallation<NixieRole>,
  nixie: Nixie,
  deps: NixieHostDeps & { readonly stopNetwork: () => void },
): Promise<OpenedHost> {
  const started = await resolveHostStart(
    startHost(installation, nixie.plan, {
      stopTimeoutMs: NIXIE_STOP_TIMEOUT_MS,
    }),
    { search: nixie.built.search, stopNetwork: deps.stopNetwork },
  );

  if (started.kind === 'refused') {
    return started;
  }

  const host = started.host;

  logPromptsWithoutSafety(
    nixie.built.log,
    nixie.built.assistant.instructions.readPromptsWithoutSafety(),
  );

  logUnusedPrompts(nixie.built.log, nixie.built.assistant.instructions.readUnusedPrompts());

  const actors = installation.actors;
  const capabilities = nixie.capabilities;
  const copies = nixie.built.modelChoice.copies;
  const hostCommands = host.capability(actors.host, capabilities.for('host'));
  let sessions: Awaited<ReturnType<typeof endRestoredSessions>>;

  try {
    const original = await host.writePorts((wired) =>
      readAgentsInstalled(wired)
        ? nixie.built.assistant.agents.registerOriginal(wired)
        : Promise.resolve(null),
    );

    if (original?.kind === 'mismatched') {
      nixie.built.log('agents.original-mismatched', { agentID: original.agentID }, 'error');
    }

    // A feature can send to the conversation from here on, before you first write in it.
    const installed = host.effects();

    const conversationOperations = capabilities
      .for('conversation')
      .filter(
        (name): name is Extract<typeof name, keyof NixieOperations | `what ${string} brings`> =>
          name.startsWith('what ') || installed.has(name),
      );

    await nixie.built.assistant.openConversation(host, (actor, ceiling, cause) =>
      host.capability(
        actor,
        conversationOperations.filter((operation) => ceiling?.includes(operation) ?? true),
        { cause },
      ),
    );

    sessions = await endRestoredSessions({
      restoredFrom: host.restoredFrom,
      signOutAll: (once) => hostCommands.act('devices.sign-out-all', {}, { once }),
    });
  } catch (error) {
    await toSettledResult(host.stop({ graceMs: 0 }));

    deps.stopNetwork();
    throw error;
  }

  if (sessions.kind === 'refused') {
    await toSettledResult(host.stop({ graceMs: 0 }));

    deps.stopNetwork();

    return sessions;
  }

  const makeYours = (cause: readonly SubjectRef[]) =>
    host.capability(actors.owner, capabilities.for('you'), {
      transport: WEB_TRANSPORT,
      inspection: true,
      cause,
    });

  const signIn = host.capability(actors['sign-in'], capabilities.for('sign-in'), {
    transport: WEB_TRANSPORT,
  });

  const reader = host.capability(actors.reader, capabilities.for('reader'), {
    transport: WEB_TRANSPORT,
    inspection: true,
  });

  const screenOn = (sessionID: string) =>
    host.capability(actors.screen, capabilities.for('screen'), {
      transport: WEB_TRANSPORT,
      cause: [{ type: SESSION_SUBJECT_TYPE, id: sessionID }],
    });

  const youOn = (sessionID: string) => makeYours([{ type: SESSION_SUBJECT_TYPE, id: sessionID }]);

  const pickCapability = (caller: Caller) =>
    match(caller)
      .returnType<ReturnType<OpenCapability> & Pick<UntypedCapability, 'listOffered'>>()
      .with({ kind: 'session', sessionKind: APP_KIND }, (session) => youOn(session.sessionID))
      .with({ kind: 'session', sessionKind: SCREEN_KIND }, (session) => screenOn(session.sessionID))
      .with({ kind: 'session' }, (session) => {
        throw new Error(`no caller has a session of the kind ${session.sessionKind}`);
      })
      .with({ kind: 'reader' }, () => reader)
      .with({ kind: 'signed-out' }, () => signIn)
      .exhaustive();

  return {
    kind: 'started',
    nixie: {
      installationID: installation.id,
      actors,
      host,
      log: nixie.built.log,
      health: nixie.built.health,
      you: makeYours([]),
      youOn,
      openCapability: pickCapability,
      listOffered: (caller) => host.readPorts((wired) => pickCapability(caller).listOffered(wired)),
      devices: nixie.built.devices,
      tapKeys: {
        readNeeds: (act) => host.readPorts((wired) => nixie.built.vault.readLockNeeds(wired, act)),
        run: (given, keyFor, work) =>
          nixie.built.vault.runWithTapKey(host.readPorts, given, keyFor, work),
        readCopies: () => host.readPorts(nixie.built.vault.readLockCopies),
      },
      finishSignIn: nixie.built.secretsService.finishSignIn,
      files: nixie.built.files.web,
      connections: [nixie.built.calls.sound, nixie.built.computer.watch],
      screens: nixie.built.screens.serve({
        read: host.readPorts,
        write: host.writePorts,
        clock: deps.clock,
      }),
      origin: deps.origin ?? null,
      downloads:
        copies === null
          ? {}
          : {
              'request-copies': {
                operation: 'models.read-copy',
                toInput: (id) => ({ requestID: id }),
                readOpened: (id) => copies.readCopyBody(id, { read: host.readPorts }),
              },
            },
      readCurrentPreviews: async () => {
        const agent = nixie.built.assistant.agent;
        const threadID = CONVERSATION_THREAD_ID;

        const turnID = await agent.readOpenTurnID(threadID);

        if (turnID === null) {
          return [];
        }

        const opened = [{ kind: 'turn-started', threadID, turnID } as const];

        // A turn whose model can't be reached tries nothing at its retry's time.
        const waitsFor = agent.readModelWait(threadID);

        if (waitsFor !== null) {
          return [...opened, { kind: 'model-wait', threadID, waitsFor }];
        }

        const retry = await agent.readRetry(threadID);

        return [
          ...opened,
          ...(retry === null ? [] : [{ kind: 'retry-wait', threadID, ...retry } as const]),
        ];
      },
      hostCommands,
      stop: async (options) => {
        // The host's stop closes search within its budget, so a stop that throws leaves search to it.
        const stopped = await host.stop(options).catch((error: unknown) => {
          deps.stopNetwork();
          throw error;
        });

        // Ends a renewal still in flight, which the host's stop doesn't wait for.
        deps.stopNetwork();

        return stopped;
      },
    },
  };
}
