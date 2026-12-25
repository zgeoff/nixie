import { endRestoredSessions } from '@heynixie/devices';
import { openInstallation, startHost } from '@heynixie/kernel';
import type { Actor, Clock, Feature, HostPlan, IDSource, Log, Service } from '@heynixie/kernel';
import {
  createBackupSource,
  createDiskCheck,
  createStoreCheck,
  createUpgradeCopy,
  openInstalledStore,
} from '@heynixie/store-sqlite';
import type { KeptFolder, StoreFiles } from '@heynixie/store-sqlite';
import { toSettledResult } from '@zgeoff/std';
import { buildSmall } from './build-small.ts';
import type { SmallOptions } from './build-small.ts';
import { BACKUP_EVERY_MS, DISK_FULL_PERCENT, ROLES } from './constants.ts';
import { listSmallSurfaces } from './surfaces/list-small-surfaces.ts';

export interface SmallParts extends Pick<
  SmallOptions,
  'homeZone' | 'model' | 'network' | 'origin'
> {
  readonly files: StoreFiles;

  // The folder that a backup job reads, or null for no backups.
  readonly backupDir: string | null;
  readonly clock: Clock;
  readonly ids: IDSource;
  readonly log: Log;
}

// It keeps no files, in a folder or in the store.
const NO_FILES: KeptFolder = { filesDir: null, listKept: () => Promise.resolve([]) };

// Starts the small distribution on an installed store. A refusal leaves the store closed.
export async function startSmall(parts: SmallParts) {
  const started = await startOnStore(parts, ROLES, (actors, options) =>
    buildSmall(actors, options, listSmallSurfaces),
  );

  if (started.kind === 'refused') {
    return started;
  }

  const host = started.host;
  const hostCommands = host.capability(started.actors.host, started.built.capabilities.for('host'));

  const openForWork = async () => {
    // A reminder can come to the conversation from here on, before you first write in it.
    await host.writePorts((wired) => started.built.openConversation(wired));

    return endRestoredSessions({
      restoredFrom: host.restoredFrom,
      signOutAll: (once) => hostCommands.act('devices.sign-out-all', {}, { once }),
    });
  };

  const sessions = await openForWork().catch(async (error: unknown) => {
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
    devices: started.built.devices,
    health: started.built.health,
    log: started.built.log,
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
  const { files, backupDir, ...options } = parts;

  const opened = await openInstalledStore(files, {
    log: parts.log,
  });

  if (opened.kind === 'refused') {
    return opened;
  }

  const upgrade = createUpgradeCopy(opened.store, { ...parts, dataPath: files.dataPath });

  const installation = await openInstallation(opened.store, {
    keyRing: opened.keyRing,
    clock: parts.clock,
    ids: parts.ids,
    roles,
    rootKeyTexts: opened.rootKeyTexts,
    beforeUpgrade: upgrade.before,
    endUpgrade: upgrade.end,
  }).catch(async (error: unknown) => {
    await opened.store.close();

    throw error;
  });

  if (installation.kind === 'refused') {
    await opened.store.close();

    return installation;
  }

  const built = build(installation.actors, {
    ...options,
    mountedSecrets: new Set(opened.rootKeyTexts),
    backups:
      backupDir === null
        ? null
        : createBackupSource(
            opened.store,
            opened.keyRing,
            {
              dataPath: files.dataPath,
              keptFolder: NO_FILES,
              backup: { folder: backupDir, everyMs: BACKUP_EVERY_MS },
            },
            parts,
          ),
    checks: [
      createStoreCheck(opened.store, files.dataPath),
      createDiskCheck({
        paths: [files.dataPath, ...(backupDir === null ? [] : [backupDir])],
        fullPercent: DISK_FULL_PERCENT,
      }),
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
