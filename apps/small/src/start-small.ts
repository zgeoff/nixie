import { endRestoredSessions } from '@heynixie/devices';
import { openInstallation, startHost } from '@heynixie/kernel';
import type { Actor, Clock, Feature, HostPlan, IDSource, Log, Service } from '@heynixie/kernel';
import { createDiskCheck, createStoreCheck, openInstalledStore } from '@heynixie/store-sqlite';
import type { StoreFiles } from '@heynixie/store-sqlite';
import { toSettledResult } from '@zgeoff/std';
import { buildSmall } from './build-small.ts';
import type { SmallOptions } from './build-small.ts';
import { DISK_FULL_PERCENT, ROLES } from './constants.ts';

export interface SmallParts {
  readonly files: StoreFiles;
  readonly clock: Clock;
  readonly ids: IDSource;
  readonly log: Log;
}

// Starts the small distribution on an installed store. A refusal leaves the store closed.
export async function startSmall(parts: SmallParts) {
  const started = await startOnStore(parts, ROLES, buildSmall);

  if (started.kind === 'refused') {
    return started;
  }

  const host = started.host;
  const hostCommands = host.capability(started.actors.host, started.built.capabilities.for('host'));

  const sessions = await endRestoredSessions({
    restoredFrom: host.restoredFrom,
    signOutAll: (once) => hostCommands.act('devices.sign-out-all', {}, { once }),
  }).catch(async (error: unknown) => {
    await toSettledResult(host.stop({ graceMs: 0 }));

    throw error;
  });

  if (sessions.kind === 'refused') {
    await host.stop({ graceMs: 0 });

    return sessions;
  }

  return {
    kind: started.kind,
    host,
    actors: started.actors,
    capabilities: started.built.capabilities,
    signedIn: started.built.signedIn,
    health: started.built.health,
    storeEnded: started.storeEnded,
  };
}

// The same start, on the roles and the plan that the caller gives. It ends no session of a restored
// store.
export async function startOnStore<
  const Role extends string,
  const Features extends readonly Feature[],
  const Services extends readonly Service[],
  Built extends { readonly plan: HostPlan<Features, Services> },
>(
  parts: SmallParts,
  roles: Readonly<Record<Role, string>>,
  build: (
    actors: Readonly<Record<Role, Actor>>,
    options: SmallOptions,
  ) => Built & { readonly plan: HostPlan<Features, Services> },
) {
  const opened = await openInstalledStore(parts.files, {
    log: parts.log,
  });

  if (opened.kind === 'refused') {
    return opened;
  }

  const installation = await openInstallation(opened.store, {
    keyRing: opened.keyRing,
    clock: parts.clock,
    ids: parts.ids,
    roles,
  }).catch(async (error: unknown) => {
    await opened.store.close();

    throw error;
  });

  if (installation.kind === 'refused') {
    await opened.store.close();

    return installation;
  }

  const built = build(installation.actors, {
    log: parts.log,
    clock: parts.clock,
    checks: [
      createStoreCheck(opened.store),
      createDiskCheck({ paths: [parts.files.dataPath], fullPercent: DISK_FULL_PERCENT }),
    ],
  });

  const started = await startHost(installation, built.plan);

  if (started.kind === 'refused') {
    return started;
  }

  return {
    kind: 'started' as const,
    host: started.host,
    actors: installation.actors,
    built,

    // Nothing works once the store's thread has ended.
    storeEnded: opened.store.ended,
  };
}
