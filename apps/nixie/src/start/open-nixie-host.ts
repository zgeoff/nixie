import type { Capability, Host, KeyRing, OperationsOf } from '@heynixie/kernel';
import { readInstallation, startHost } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import invariant from 'tiny-invariant';
import { TASK_ONLY_OPERATIONS } from '../loop/build-nixie-assistant.ts';
import { buildSessionPort } from '../transport/sessions/build-session-port.ts';
import type { SessionPort } from '../transport/types.ts';
import { buildNixieHostPlan } from './build-nixie-host-plan.ts';
import type { NixieFeatures, NixieHostDeps, NixiePlanOptions } from './build-nixie-host-plan.ts';
import { HOST_CODE_OPERATIONS, NIXIE_STOP_TIMEOUT_MS, SIGN_IN_OPERATIONS } from './constants.ts';
import { pickNixieActors } from './pick-nixie-actors.ts';
import type { NixieActors } from './pick-nixie-actors.ts';

export type NixieOperations = OperationsOf<NixieFeatures['features']>;

type HostCodeOperation = (typeof HOST_CODE_OPERATIONS)[number];

type SignInOperation = (typeof SIGN_IN_OPERATIONS)[number];

type TaskOnlyOperation = (typeof TASK_ONLY_OPERATIONS)[number];

export type { NixieHostDeps } from './build-nixie-host-plan.ts';

export interface NixieHostOptions extends NixiePlanOptions {
  // install creates the installation and its actors; start refuses a store with none; conversion
  // runs on a store an install or import staged, before it activates.
  readonly mode: 'install' | 'start' | 'conversion';
}

export interface NixieHost {
  // The installation's own ID, which names what belongs to it outside the store, such as sandboxes.
  readonly installationID: string;
  readonly actors: NixieActors;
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

// Starts the standard distribution's host on a store that is open and locked. A refusal closes the
// store.
export async function openNixieHost(
  store: Store,
  keyRing: KeyRing,
  options: NixieHostOptions,
  deps: NixieHostDeps,
): Promise<OpenedHost> {
  // Only a plain start runs turns, so install and import never reach the model or open the encoder.
  const planDeps = options.mode === 'start' ? deps : { clock: deps.clock, ids: deps.ids };
  const nixie = buildNixieHostPlan(store, keyRing, options, planDeps);

  const started = await startHost(nixie.plan, {
    mode: options.mode,
    stopTimeoutMs: NIXIE_STOP_TIMEOUT_MS,
  }).catch(async (error: unknown) => {
    await nixie.closeSearch();

    throw error;
  });

  if (started.kind === 'refused') {
    const closing = await nixie.closeSearch();

    return { ...started, detail: [started.detail, ...closing].join('; ') };
  }

  const host = started.host;
  const actors = pickNixieActors(host.actors);

  const installation = await readInstallation(store);

  invariant(installation !== null, 'a started host has no installation');

  const signIn = host.capability(actors.signIn, [...SIGN_IN_OPERATIONS], {
    transport: 'http',
    inspection: true,
  });

  const you = host.capabilityAllExcept(
    actors.owner,
    [...HOST_CODE_OPERATIONS, ...SIGN_IN_OPERATIONS, ...TASK_ONLY_OPERATIONS],
    {
      transport: 'http',
      inspection: true,
    },
  );

  return {
    kind: 'started',
    nixie: {
      installationID: installation.installationID,
      actors,
      host,
      you,
      sessions: buildSessionPort({
        signIn,
        you: host.capability(actors.owner, ['devices.sign-out']),
        sessionKinds: {
          app: (sessionID) =>
            you.narrowUnchecked(you.reach, [{ type: 'devices.session', id: sessionID }]),
        },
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
