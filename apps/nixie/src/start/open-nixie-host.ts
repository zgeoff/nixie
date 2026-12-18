import { startHost } from '@heynixie/kernel';
import type { Capabilities, Capability, Host, KeyRing, OpenedInstallation } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import { endUpgrade } from '../backup/write-upgrade-copy.ts';
import { buildSessionPort } from '../transport/sessions/build-session-port.ts';
import type { SessionPort } from '../transport/types.ts';
import type { buildNixieCapabilities } from './build-nixie-capabilities.ts';
import type { NixieOperations } from './build-nixie-features.ts';
import { buildNixieSetUp } from './build-nixie-set-up.ts';
import type { NixieHostDeps, NixieSetUpOptions } from './build-nixie-set-up.ts';
import { openNixieInstallation } from './open-nixie-installation.ts';
import type { NixieActors, NixieRole } from './pick-nixie-actors.ts';

export type { NixieHostDeps } from './build-nixie-set-up.ts';

type TableOf<Given> = Given extends Capabilities<infer Table> ? Table : never;

type NixieTable = TableOf<ReturnType<typeof buildNixieCapabilities>>;

// What the table gives one caller.
type OperationsFor<Caller extends string> = Pick<
  NixieOperations,
  {
    [Name in keyof NixieTable]: Caller extends NixieTable[Name][number] ? Name : never;
  }[keyof NixieTable]
>;

export interface NixieHostOptions extends NixieSetUpOptions {
  readonly mode: 'install' | 'start';

  // Where the store is, so a start that upgrades it keeps a copy beside it first.
  readonly storePath?: string;
}

export interface NixieHost {
  // The installation's own ID, which names what belongs to it outside the store, such as sandboxes.
  readonly installationID: string;
  readonly actors: NixieActors;
  readonly host: Host<NixieOperations>;

  // Yours, as a signed-in client reaches it. Your own reads through it are routine.
  readonly you: Capability<OperationsFor<'you'>>;
  readonly sessions: SessionPort;

  // The host command's, which issues a sign-in code while nobody is signed in.
  readonly hostCodes: Capability<OperationsFor<'host'>>;
  readonly stop: Host<NixieOperations>['stop'];
}

export type OpenedHost =
  | { readonly kind: 'started'; readonly nixie: NixieHost }
  | { readonly kind: 'refused'; readonly reason: string; readonly detail: string };

// Opens the installation on a store that is open and locked, then starts the standard
// distribution's host on it. A refusal closes the store.
export async function openNixieHost(
  store: Store,
  keyRing: KeyRing,
  options: NixieHostOptions,
  deps: NixieHostDeps,
): Promise<OpenedHost> {
  const installation = await openNixieInstallation(store, keyRing, options, deps);

  if (installation.kind === 'refused') {
    await store.close();

    return installation;
  }

  const started = await startOnInstallation(installation, options, deps);

  // This version works on the store, so the next upgrade may replace the copy.
  if (started.kind === 'started' && options.storePath !== undefined) {
    endUpgrade(options.storePath);
  }

  return started;
}

// The same on an installation that is already open, such as one an install staged. A refusal closes
// the store.
export async function startOnInstallation(
  installation: OpenedInstallation<NixieRole>,
  options: NixieSetUpOptions,
  deps: NixieHostDeps,
): Promise<OpenedHost> {
  const nixie = buildNixieSetUp(installation, options, deps);

  const started = await startHost(installation, nixie.setUp);

  if (started.kind === 'refused') {
    return started;
  }

  const host = started.host;
  const actors = nixie.actors;
  const capabilities = nixie.capabilities;
  const client = { transport: 'http', inspection: true } as const;
  const you = host.capability(actors.owner, capabilities.for('you'), client);

  return {
    kind: 'started',
    nixie: {
      installationID: installation.id,
      actors,
      host,
      you,
      sessions: buildSessionPort({
        signIn: host.capability(actors.signIn, capabilities.for('sign-in'), client),
        you: host.capability(actors.owner, ['devices.sign-out']),
        sessionKinds: {
          app: (sessionID) =>
            you.narrowUnchecked(you.reach, [{ type: 'devices.session', id: sessionID }]),
        },
        recordUse: (sessionID) =>
          host.writePorts((wired) => nixie.built.signIn.recordUse(wired, sessionID)),
      }),
      hostCodes: host.capability(actors.host, capabilities.for('host')),
      stop: host.stop,
    },
  };
}
