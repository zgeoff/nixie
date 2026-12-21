import { createStoreStorage } from '@heynixie/files';
import type { FilesWeb } from '@heynixie/files';
import type { Capability, Host, KeyRing, OpenedInstallation } from '@heynixie/kernel';
import { listOperations, openInstallation, startHost } from '@heynixie/kernel';
import { openNetwork, resolveHostAddresses } from '@heynixie/network';
import type { Store } from '@heynixie/storage';
import { buildSessionPort } from '../transport/sessions/build-session-port.ts';
import type { SessionPort } from '../transport/types.ts';
import type { NixieOperations } from './build-nixie-features.ts';
import { buildNixie } from './build-nixie.ts';
import type { Nixie, NixieHostDeps, NixiePlanOptions } from './build-nixie.ts';
import { buildStoppableWaysOut } from './build-stoppable-ways-out.ts';
import { LONG_QUESTION_OPERATIONS, NIXIE_ROLES, NIXIE_STOP_TIMEOUT_MS } from './constants.ts';
import { findConsentIssue } from './find-consent-issue.ts';
import type { Actors, NixieRole } from './types.ts';

export type { NixieOperations } from './build-nixie-features.ts';

// The host command's: the codes that sign a device in while nobody can.
type HostCodeOperation = 'devices.issue-operator-code';

// A thread's own, and what only the host command and sign-in reach.
type NotYoursOperation =
  | HostCodeOperation
  | 'devices.enrol'
  | 'devices.check'
  | 'tasks.send'
  | 'kernel.withdraw';

export type { NixieHostDeps, NixiePlanOptions } from './build-nixie.ts';

export interface NixieHost {
  // The installation's own ID, which names what belongs to it outside the store, such as sandboxes.
  readonly installationID: string;
  readonly actors: Actors;
  readonly host: Host<NixieOperations>;

  // Yours, as a signed-in client reaches it. Your own reads through it are routine.
  readonly you: Capability<Omit<NixieOperations, NotYoursOperation>>;
  readonly sessions: SessionPort;

  // The bytes of the files a client uploads and opens.
  readonly files: FilesWeb;

  // The host command's, which issues a sign-in code while nobody is signed in.
  readonly hostCodes: Capability<Pick<NixieOperations, HostCodeOperation>>;
  readonly stop: Host<NixieOperations>['stop'];
}

export type OpenedHost =
  | { readonly kind: 'started'; readonly nixie: NixieHost }
  | { readonly kind: 'refused'; readonly reason: string; readonly detail: string };

// What opens the installation beside the host's clock and IDs.
export interface NixieOpening {
  readonly keyRing: KeyRing;

  // Runs once before an upgrade changes the store, such as to copy it. Left out, an upgrade keeps no
  // copy.
  readonly beforeUpgrade?: () => Promise<void>;

  // Ends any upgrade on every good start, once the host is whole, such as to take the keys out of
  // each copy.
  readonly endUpgrade?: () => Promise<void>;
}

type ResolvedPlan =
  | {
      readonly kind: 'planned';
      readonly installation: OpenedInstallation<NixieRole>;
      readonly nixie: Nixie;
      readonly stopNetwork: () => void;
    }
  | { readonly kind: 'refused'; readonly reason: string; readonly detail: string };

// Starts the standard distribution's host on a store that is open and locked. A refusal or a throw
// closes the store, which frees its writer lock.
export async function openNixieHost(
  store: Store,
  opening: NixieOpening,
  options: NixiePlanOptions,
  deps: NixieHostDeps,
): Promise<OpenedHost> {
  let resolved: ResolvedPlan;

  try {
    resolved = await resolveNixiePlan(store, opening, options, deps);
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
  opening: NixieOpening,
  options: NixiePlanOptions,
  deps: NixieHostDeps,
): Promise<ResolvedPlan> {
  const installation = await openInstallation(store, {
    ...opening,
    clock: deps.clock,
    ids: deps.ids,
    roles: NIXIE_ROLES,
  });

  if (installation.kind === 'refused') {
    return installation;
  }

  const network = buildStoppableWaysOut(
    deps.network ??
      openNetwork({ resolveHost: resolveHostAddresses, deniedRanges: deps.deniedRanges ?? [] }),
  );

  const nixie = buildNixie(installation.actors, {
    ...options,
    ...deps,
    fileStorage: deps.fileStorage ?? createStoreStorage(store),
    network: network.waysOut,
  });

  const issue = findConsentIssue(
    LONG_QUESTION_OPERATIONS,
    listOperations(nixie.features, nixie.services).map((listed) => listed.operation),
  );

  if (issue !== null) {
    network.stop();

    const closing = await nixie.closeSearch();

    return { kind: 'refused', reason: 'consent', detail: [issue, ...closing].join('; ') };
  }

  return { kind: 'planned', installation, nixie, stopNetwork: network.stop };
}

async function startNixie(
  installation: OpenedInstallation<NixieRole>,
  nixie: Nixie,
  deps: NixieHostDeps & { readonly stopNetwork: () => void },
): Promise<OpenedHost> {
  const started = await startHost(installation, nixie, {
    stopTimeoutMs: NIXIE_STOP_TIMEOUT_MS,
    ...(deps.onWorkerFailure === undefined ? {} : { onWorkerFailure: deps.onWorkerFailure }),
  }).catch(async (error: unknown) => {
    deps.stopNetwork();

    await nixie.closeSearch();

    throw error;
  });

  if (started.kind === 'refused') {
    deps.stopNetwork();

    const closing = await nixie.closeSearch();

    return { ...started, detail: [started.detail, ...closing].join('; ') };
  }

  const host = started.host;
  const actors = installation.actors;
  const capabilities = nixie.capabilities;

  const signIn = host.capability(actors['sign-in'], capabilities.for('sign-in'), {
    transport: 'http',
    inspection: true,
  });

  return {
    kind: 'started',
    nixie: {
      installationID: installation.id,
      actors,
      host,
      you: host.capability(actors.owner, capabilities.for('you'), {
        transport: 'http',
        inspection: true,
      }),
      sessions: buildSessionPort({
        signIn,
        you: host.capability(
          actors.owner,
          capabilities
            .for('you')
            .filter((name): name is 'devices.sign-out' => name === 'devices.sign-out'),
        ),
        recordUse: (sessionID) =>
          host.writePorts((wired) => nixie.built.signIn.recordUse(wired, sessionID)),
      }),
      files: nixie.built.files.web,
      hostCodes: host.capability(actors.host, capabilities.for('host')),
      stop: async () => {
        const stopped = await host.stop().catch(async (error: unknown) => {
          deps.stopNetwork();

          await nixie.closeSearch();

          throw error;
        });

        // Ends a renewal still in flight, which the host's stop doesn't wait for.
        deps.stopNetwork();

        const closing = await nixie.closeSearch();

        return { ...stopped, abandoned: [...stopped.abandoned, ...closing] };
      },
    },
  };
}
