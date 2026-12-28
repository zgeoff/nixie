import invariant from 'tiny-invariant';
import type { KeyRing, Store } from '../core-tier/types.ts';
import type { Actor, Clock, IDSource, StartResult } from '../types.ts';
import { buildHeldInstallation } from './build-held-installation.ts';
import { installationKey } from './installation-key.ts';
import type { HeldInstallation } from './installation-key.ts';
import { resolveKernelInstallation } from './resolve-kernel-installation.ts';

// What every way to open an installation needs, a new and empty one included.
export interface InstallationParts<Role extends string = string> {
  readonly keyRing: KeyRing;
  readonly clock: Clock;
  readonly ids: IDSource;

  // Each role the distribution acts as, with its label. The installation keeps one actor ID for
  // each.
  readonly roles: Readonly<Record<Role, string>>;
}

// Why an upgrade can't begin. Nothing has changed the store yet.
export interface UpgradeRefusal {
  readonly kind: 'refused';
  readonly reason: 'no-room';
  readonly detail: string;
}

// What keeps a store that holds data safe. None has a default, so a distribution that wants no copy
// says null.
export interface StoreGuards {
  // The root key in each form that a text writes it, as the store's adapter gives them. startHost
  // refuses a plan whose scrubText or scrubPayload leaves one in.
  readonly rootKeyTexts: readonly string[];

  // Runs once before an upgrade changes a store, whether it migrates a table or only rebuilds a
  // projection, such as to copy it. A refusal or a throw stops the start and leaves the store as it
  // was.
  readonly beforeUpgrade: (() => Promise<UpgradeRefusal | null>) | null;

  // Ends any upgrade, this start's or one an earlier start left, such as a killed one. It runs on
  // every start once the host is whole, whether or not the start migrated anything, and never after
  // a failed start. A throw is reported, and the host still starts.
  readonly endUpgrade: (() => Promise<void>) | null;
}

export interface Opening<Role extends string = string>
  extends InstallationParts<Role>, StoreGuards {}

export interface OpenedInstallation<Role extends string = string> {
  readonly kind: 'opened';
  readonly id: string;
  readonly actors: Readonly<Record<Role, Actor>>;
  readonly [installationKey]: HeldInstallation;
}

export type InstallationRefused = Extract<StartResult<never>, { kind: 'refused' }>;

// The installation and its actors, before any feature is built, so a feature can take an actor's
// ID as a plain value. Refuses an empty store, and one whose installation never finished. Makes
// an actor only for a role that is new to the installation. On a refusal the caller closes the store.
export async function openInstallation<const Role extends string>(
  store: Store,
  opening: Opening<Role>,
): Promise<OpenedInstallation<Role> | InstallationRefused> {
  const held = buildHeldInstallation(store, opening, opening);

  const resolved = await resolveKernelInstallation(held, 'start');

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
