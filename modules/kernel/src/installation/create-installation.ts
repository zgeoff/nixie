import invariant from 'tiny-invariant';
import type { Store } from '../core-tier/types.ts';
import { openHostStore } from '../host/open-host-store.ts';
import { startKernelHost } from '../host/start-host.ts';
import type { ActionResult, Actor, Feature, HostPlan, KernelPlan, Service } from '../types.ts';
import { activateInstallation } from './activate-installation.ts';
import { buildHeldInstallation } from './build-held-installation.ts';
import type { HeldInstallation } from './installation-key.ts';
import { hasEveryRole } from './open-installation.ts';
import type { InstallationParts, InstallationRefused } from './open-installation.ts';
import { resolveKernelInstallation } from './resolve-kernel-installation.ts';

export type Initialize<Role extends string> = (
  act: (role: Role, operation: string, input: unknown) => Promise<ActionResult>,
) => Promise<void>;

interface BuiltInstallation<
  Role extends string,
  Features extends readonly Feature[],
  Services extends readonly Service[],
> {
  readonly plan: HostPlan<Features, Services>;

  // Runs once before activation. Sends and workers stay held until normal startup.
  readonly initialize?: Initialize<Role>;
}

export interface Creation<
  Role extends string,
  Features extends readonly Feature[],
  Services extends readonly Service[],
> extends InstallationParts<Role> {
  // The distribution can use the installation's actor IDs in its starter actions.
  readonly build: (
    actors: Readonly<Record<Role, Actor>>,
  ) => BuiltInstallation<Role, Features, Services>;
}

export interface CreationPoints {
  // Test-only: runs once the store is staged, before any feature's table is made.
  readonly afterStaging?: () => Promise<void>;

  // Test-only: runs inside the activation's transaction, after its writes and before the commit.
  readonly beforeCommit?: () => Promise<void>;
}

export type CreatedInstallation<Role extends string> =
  | {
      readonly kind: 'created';
      readonly id: string;
      readonly actors: Readonly<Record<Role, Actor>>;
    }
  | InstallationRefused;

// Stage the installation before running setup. Only the final commit permits a normal start.
// A failed setup leaves the store staged. Creation always closes the store.
export function createInstallation<
  const Role extends string,
  const Features extends readonly Feature[],
  const Services extends readonly Service[] = readonly [],
>(store: Store, creation: Creation<Role, Features, Services>): Promise<CreatedInstallation<Role>> {
  return createInstallationAt(store, creation, {});
}

export async function createInstallationAt<
  const Role extends string,
  const Features extends readonly Feature[],
  const Services extends readonly Service[] = readonly [],
>(
  store: Store,
  creation: Creation<Role, Features, Services>,
  points: CreationPoints,
): Promise<CreatedInstallation<Role>> {
  try {
    return await runCreation(buildHeldInstallation(store, creation, null), creation, points);
  } finally {
    await store.close();
  }
}

async function runCreation<
  const Role extends string,
  const Features extends readonly Feature[],
  const Services extends readonly Service[],
>(
  held: HeldInstallation,
  creation: Creation<Role, Features, Services>,
  points: CreationPoints,
): Promise<CreatedInstallation<Role>> {
  const resolved = await resolveKernelInstallation(held, 'stage');

  if (resolved.kind === 'refused') {
    return resolved;
  }

  const actors = Object.fromEntries(resolved.actors);

  invariant(hasEveryRole(actors, creation.roles), 'every declared role keeps an actor');

  await points.afterStaging?.();

  const built = creation.build(actors);

  // Stopping the setup host must leave the store open for activation.
  const plan: KernelPlan<Features, Services> = {
    ...built.plan,
    store: { ...held.store, close: () => Promise.resolve() },
    keyRing: held.keyRing,
    clock: held.clock,
    ids: held.ids,
    actors: held.roles,
  };

  const prepared =
    built.initialize === undefined
      ? await openHostStore(plan, 'migrate', {})
      : await runSetup(plan, built.initialize, actors);

  if (prepared?.kind === 'refused') {
    return prepared;
  }

  const activated = await activateInstallation(
    { store: held.store, clock: held.clock, actors: held.roles },
    points,
  );

  if (activated.kind === 'refused') {
    return activated;
  }

  return { kind: 'created', id: activated.installationID, actors };
}

// Stop the host before activation, even when a starter action throws.
async function runSetup<Role extends string>(
  plan: KernelPlan<readonly Feature[]>,
  initialize: Initialize<Role>,
  actors: Readonly<Record<Role, Actor>>,
): Promise<InstallationRefused | null> {
  const started = await startKernelHost(plan, { step: 'setup', workers: 'manual' });

  if (started.result.kind === 'refused' || started.opened === null) {
    invariant(started.result.kind === 'refused', 'a started host has its kernel');

    return started.result;
  }

  const host = started.result.host;
  const context = started.opened.context;

  try {
    // Request one operation so unrelated tools with matching names cannot block setup.
    await initialize((role, operation, input) =>
      context.operations.get(operation) === undefined
        ? Promise.resolve({ kind: 'unreachable', operation })
        : host.capability(actors[role], [operation]).actByName(operation, input),
    );
  } finally {
    await host.stop({ graceMs: 0 });
  }

  return null;
}
