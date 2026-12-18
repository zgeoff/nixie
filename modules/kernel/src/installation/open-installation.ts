import { openEventLog } from '@heynixie/events';
import invariant from 'tiny-invariant';
import { listOwnerSchemas } from '../host/list-owner-schemas.ts';
import type { Actor, HostPlan, ImportedActor, StartResult } from '../types.ts';
import { installationKey } from './installation-key.ts';
import type { HeldInstallation } from './installation-key.ts';
import { resolveInstallation } from './resolve-installation.ts';

export interface InstallationOptions<Role extends string> extends Pick<
  HostPlan<readonly []>,
  'keyRing' | 'clock' | 'ids'
> {
  // Each actor the distribution acts as, with its label. A start keeps the ID of each one the store
  // has, and gives a new one an ID.
  readonly roles: Readonly<Record<Role, string>>;

  // start by default, which refuses a store with no installation. install makes one on an empty store.
  // stage makes one that only an import may write to, until activateImport. A host started on it
  // runs no worker, no send and no operation that declares one.
  readonly mode?: 'start' | 'install' | 'stage';

  // Actors to keep with these IDs, such as an import's.
  readonly importedActors?: readonly ImportedActor[];

  // Runs once before an upgrade changes a store that holds anything, such as to copy it, whether the
  // kernel's tables change here or a feature's do in startHost. A throw leaves the store as it was.
  readonly beforeUpgrade?: () => Promise<void>;
}

export interface OpenedInstallation<Role extends string> {
  readonly kind: 'opened';
  readonly id: string;
  readonly actors: Readonly<Record<Role, Actor>>;
  readonly [installationKey]: HeldInstallation;
}

export type InstallationRefused = Extract<StartResult<never>, { kind: 'refused' }>;

// The installation and its actors, before any feature is built, so a feature can take an actor's ID
// as a plain value. Then pass it to startHost, or to stageImport for an import. A refusal leaves the store open.
export async function openInstallation<const Role extends string>(
  store: HostPlan<readonly []>['store'],
  options: InstallationOptions<Role>,
): Promise<OpenedInstallation<Role> | InstallationRefused> {
  const schemas = listOwnerSchemas([]);
  const roles = listRoles(options.roles);
  const copying: { isDone: boolean } = { isDone: false };

  const beforeUpgrade = async (): Promise<void> => {
    if (!copying.isDone) {
      await options.beforeUpgrade?.();

      copying.isDone = true;
    }
  };

  const pending = await store.readPendingMigrations(schemas);

  if (pending > 0) {
    await beforeUpgrade();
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
        declared: roles,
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

  return {
    kind: 'opened',
    id: resolved.installationID,
    actors,
    [installationKey]: {
      store,
      keyRing: options.keyRing,
      clock: options.clock,
      ids: options.ids,
      roles,

      // After an install the installation is there, so the host starts on it.
      mode: options.mode === 'stage' ? 'conversion' : 'start',
      beforeUpgrade,
    },
  };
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
