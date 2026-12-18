import { openEventLog } from '@heynixie/events';
import invariant from 'tiny-invariant';
import { listOwnerSchemas } from '../host/list-owner-schemas.ts';
import type { Actor, HostPlan, ImportedActor, StartMode, StartResult } from '../types.ts';
import { resolveInstallation } from './resolve-installation.ts';

export interface InstallationOptions<Role extends string> extends Pick<
  HostPlan<readonly []>,
  'keyRing' | 'clock' | 'ids'
> {
  // Each actor the distribution acts as, with its label. A start keeps the ID of each one the store
  // has, and gives a new one an ID.
  readonly roles: Readonly<Record<Role, string>>;
  readonly mode?: StartMode;

  // Actors to keep with these IDs, as startHost takes.
  readonly importedActors?: readonly ImportedActor[];

  // As startHost takes. It runs here only when the kernel's own tables change.
  readonly beforeUpgrade?: () => Promise<void>;
}

export interface OpenedInstallation<Role extends string> {
  readonly kind: 'opened';
  readonly id: string;
  readonly actors: Readonly<Record<Role, Actor>>;
}

export type InstallationRefused = Extract<StartResult<never>, { kind: 'refused' }>;

// The installation and its actors, before any feature is built, so a feature can take an actor's ID
// as a plain value. Then call startHost with mode start: after an install the installation is there.
// A refusal leaves the store open.
export async function openInstallation<const Role extends string>(
  store: HostPlan<readonly []>['store'],
  options: InstallationOptions<Role>,
): Promise<OpenedInstallation<Role> | InstallationRefused> {
  const schemas = listOwnerSchemas([]);

  if (options.beforeUpgrade !== undefined && (await store.readPendingMigrations(schemas)) > 0) {
    await options.beforeUpgrade();
  }

  const migrated = await store.runMigrations(schemas, options.clock.now());

  if (migrated.kind === 'refused') {
    return {
      kind: 'refused',
      reason: 'migrate',
      detail: `${migrated.owner} ${migrated.reason}: ${migrated.detail}`,
    };
  }

  // No projections: it appends no event, and startHost brings every projection up to date.
  const log = openEventLog({
    keyRing: options.keyRing,
    ids: { uuid: () => options.ids.uuid() },
    projections: [],
    inMemory: [],
  });

  const resolved = await store.withWriteTransaction(async (tx) => {
    const check = await log.checkKeyRing(tx);

    if (check.kind === 'mismatched') {
      return {
        kind: 'refused' as const,
        reason: 'key' as const,
        detail: 'the root key is not the one this log was made with',
      };
    }

    return resolveInstallation(
      tx,
      log,
      {
        step: options.mode ?? 'start',
        declared: listRoles(options.roles),
        imported: options.importedActors ?? [],
        nowMs: options.clock.now(),
        ids: options.ids,
      },
      check.kind === 'matched',
    );
  });

  if (resolved.kind === 'refused') {
    return resolved;
  }

  const actors = Object.fromEntries(resolved.actors);

  invariant(hasEveryRole(actors, options.roles), 'every declared role keeps an actor');

  return { kind: 'opened', id: resolved.installationID, actors };
}

function listRoles(roles: Readonly<Record<string, string>>) {
  return Object.entries(roles).map(([role, label]) => ({ role, label }));
}

function hasEveryRole<Role extends string>(
  actors: Readonly<Record<string, Actor>>,
  roles: Readonly<Record<Role, string>>,
): actors is Readonly<Record<Role, Actor>> {
  return Object.keys(roles).every((role) => role in actors);
}
