import { openInstallation, startHost } from '@heynixie/kernel';
import type { Clock, IDSource, Log } from '@heynixie/kernel';
import { createDiskCheck, createStoreCheck, openInstalledStore } from '@heynixie/store-sqlite';
import type { StoreFiles } from '@heynixie/store-sqlite';
import { buildSmall } from './build-small.ts';
import { DISK_FULL_PERCENT, ROLES } from './constants.ts';

export interface SmallParts {
  readonly files: StoreFiles;
  readonly clock: Clock;
  readonly ids: IDSource;
  readonly log: Log;
}

// Starts the small distribution on an installed store. A refusal leaves the store closed.
export async function startSmall(parts: SmallParts) {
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
    roles: ROLES,
  }).catch(async (error: unknown) => {
    await opened.store.close();

    throw error;
  });

  if (installation.kind === 'refused') {
    await opened.store.close();

    return installation;
  }

  const small = buildSmall(installation.actors, {
    log: parts.log,
    clock: parts.clock,
    checks: [
      createStoreCheck(opened.store),
      createDiskCheck({ paths: [parts.files.dataPath], fullPercent: DISK_FULL_PERCENT }),
    ],
  });

  const started = await startHost(installation, small.plan);

  if (started.kind === 'refused') {
    return started;
  }

  return {
    kind: 'started' as const,
    host: started.host,
    actors: installation.actors,
    capabilities: small.capabilities,
    signedIn: small.signedIn,
    health: small.health,

    // Nothing works once the store's thread has ended.
    storeEnded: opened.store.ended,
  };
}
