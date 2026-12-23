import invariant from 'tiny-invariant';
import type { KeyRing, Store } from '../core-tier/types.ts';
import type { Actor, Clock, IDSource, StartResult } from '../types.ts';
import { buildHeldInstallation } from './build-held-installation.ts';
import { installationKey } from './installation-key.ts';
import type { HeldInstallation } from './installation-key.ts';
import { resolveKernelInstallation } from './resolve-kernel-installation.ts';

export interface Opening<Role extends string = string> {
  readonly keyRing: KeyRing;
  readonly clock: Clock;
  readonly ids: IDSource;

  // Each role the distribution acts as, with its label. The installation keeps one actor ID for
  // each.
  readonly roles: Readonly<Record<Role, string>>;

  // Runs once before an upgrade changes a store, whether it migrates a table or only rebuilds a
  // projection, such as to copy it. A throw leaves the store as it was.
  readonly beforeUpgrade?: () => Promise<void>;

  // Ends any upgrade, this start's or one an earlier start left, such as a killed one. It runs on
  // every start once the host is whole, whether or not the start migrated anything, and never after
  // a failed start. A throw is reported, and the host still starts.
  readonly endUpgrade?: () => Promise<void>;
}

export interface OpenedInstallation<Role extends string = string> {
  readonly kind: 'opened';
  readonly id: string;
  readonly actors: Readonly<Record<Role, Actor>>;
  readonly [installationKey]: HeldInstallation;
}

export type InstallationRefused = Extract<StartResult<never>, { kind: 'refused' }>;

// The installation and its actors, before any feature is built, so a feature can take an actor's
// ID as a plain value. Refuses an empty store, and one whose install or import never finished. Makes
// an actor only for a role that is new to the installation. On a refusal the caller closes the store.
export async function openInstallation<const Role extends string>(
  store: Store,
  opening: Opening<Role>,
): Promise<OpenedInstallation<Role> | InstallationRefused> {
  const held = buildHeldInstallation(store, opening);

  const resolved = await resolveKernelInstallation(held, 'start', []);

  if (resolved.kind === 'refused') {
    return resolved;
  }

  const actors = Object.fromEntries(resolved.actors);

  invariant(hasEveryRole(actors, opening.roles), 'every declared role keeps an actor');

  return { kind: 'opened', id: resolved.installationID, actors, [installationKey]: held };
}

export function hasEveryRole<Role extends string>(
  actors: Readonly<Record<string, Actor>>,
  roles: Readonly<Record<Role, string>>,
): actors is Readonly<Record<Role, Actor>> {
  return Object.keys(roles).every((role) => role in actors);
}
