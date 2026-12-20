import type { Capability, Host, KeyRing, OpenedInstallation, OperationsOf } from '@heynixie/kernel';
import { listOperations, openInstallation, startHost } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import { TASK_ONLY_OPERATIONS } from '../loop/build-nixie-assistant.ts';
import { buildSessionPort } from '../transport/sessions/build-session-port.ts';
import type { SessionPort } from '../transport/types.ts';
import { buildNixie } from './build-nixie.ts';
import type { Nixie, NixieFeatures, NixieHostDeps, NixiePlanOptions } from './build-nixie.ts';
import {
  HOST_CODE_OPERATIONS,
  LONG_QUESTION_OPERATIONS,
  NIXIE_ROLES,
  NIXIE_STOP_TIMEOUT_MS,
  SIGN_IN_OPERATIONS,
} from './constants.ts';
import { findConsentIssue } from './find-consent-issue.ts';
import type { Actors, NixieRole } from './types.ts';

export type NixieOperations = OperationsOf<NixieFeatures['features'], NixieFeatures['services']>;

type HostCodeOperation = (typeof HOST_CODE_OPERATIONS)[number];

type SignInOperation = (typeof SIGN_IN_OPERATIONS)[number];

type TaskOnlyOperation = (typeof TASK_ONLY_OPERATIONS)[number];

export type { NixieHostDeps, NixiePlanOptions } from './build-nixie.ts';

export interface NixieHost {
  // The installation's own ID, which names what belongs to it outside the store, such as sandboxes.
  readonly installationID: string;
  readonly actors: Actors;
  readonly host: Host<NixieOperations>;

  // Yours, as a signed-in client reaches it. Your own reads through it are routine.
  readonly you: Capability<
    Omit<NixieOperations, HostCodeOperation | SignInOperation | TaskOnlyOperation>
  >;
  readonly sessions: SessionPort;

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

// Starts the standard distribution's host on a store that is open and locked. A refusal closes the
// store.
export async function openNixieHost(
  store: Store,
  opening: NixieOpening,
  options: NixiePlanOptions,
  deps: NixieHostDeps,
): Promise<OpenedHost> {
  const installation = await openInstallation(store, {
    ...opening,
    clock: deps.clock,
    ids: deps.ids,
    roles: NIXIE_ROLES,
  });

  if (installation.kind === 'refused') {
    await store.close();

    return installation;
  }

  const nixie = buildNixie(installation.actors, { ...options, ...deps });

  const issue = findConsentIssue(
    LONG_QUESTION_OPERATIONS,
    listOperations(nixie.features, nixie.services).map((listed) => listed.operation),
  );

  if (issue !== null) {
    const closing = await nixie.closeSearch();

    await store.close();

    return { kind: 'refused', reason: 'consent', detail: [issue, ...closing].join('; ') };
  }

  return startNixie(installation, nixie, deps);
}

async function startNixie(
  installation: OpenedInstallation<NixieRole>,
  nixie: Nixie,
  deps: NixieHostDeps,
): Promise<OpenedHost> {
  const started = await startHost(installation, nixie, {
    stopTimeoutMs: NIXIE_STOP_TIMEOUT_MS,
    ...(deps.onWorkerFailure === undefined ? {} : { onWorkerFailure: deps.onWorkerFailure }),
  }).catch(async (error: unknown) => {
    await nixie.closeSearch();

    throw error;
  });

  if (started.kind === 'refused') {
    const closing = await nixie.closeSearch();

    return { ...started, detail: [started.detail, ...closing].join('; ') };
  }

  const host = started.host;
  const actors = installation.actors;

  const signIn = host.capability(actors['sign-in'], [...SIGN_IN_OPERATIONS], {
    transport: 'http',
    inspection: true,
  });

  return {
    kind: 'started',
    nixie: {
      installationID: installation.id,
      actors,
      host,
      you: host.capabilityAllExcept(
        actors.owner,
        [...HOST_CODE_OPERATIONS, ...SIGN_IN_OPERATIONS, ...TASK_ONLY_OPERATIONS],
        {
          transport: 'http',
          inspection: true,
        },
      ),
      sessions: buildSessionPort({
        signIn,
        you: host.capability(actors.owner, ['devices.sign-out']),
        recordUse: (sessionID) =>
          host.writePorts((wired) => nixie.built.signIn.recordUse(wired, sessionID)),
      }),
      hostCodes: host.capability(actors.host, [...HOST_CODE_OPERATIONS]),
      stop: async () => {
        const stopped = await host.stop().catch(async (error: unknown) => {
          await nixie.closeSearch();

          throw error;
        });

        const closing = await nixie.closeSearch();

        return { ...stopped, abandoned: [...stopped.abandoned, ...closing] };
      },
    },
  };
}
