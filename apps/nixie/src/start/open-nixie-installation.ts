import { openInstallation } from '@heynixie/kernel';
import type {
  ImportedActor,
  InstallationOptions,
  InstallationRefused,
  KeyRing,
  OpenedInstallation,
} from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import { writeUpgradeCopy } from '../backup/write-upgrade-copy.ts';
import type { NixieHostDeps } from './build-nixie-set-up.ts';
import { NIXIE_ROLES } from './constants.ts';
import type { NixieRole } from './pick-nixie-actors.ts';

export interface NixieInstallationOptions {
  // start refuses a store with no installation. stage makes one that nothing but an install or an
  // import may write to, until activateImport.
  readonly mode: NonNullable<InstallationOptions<NixieRole>['mode']>;

  // Where the store is, so a start that upgrades it keeps a copy beside it first.
  readonly storePath?: string;

  // Actors to keep with these IDs, such as an import's.
  readonly importedActors?: readonly ImportedActor[];
}

// Opens the installation with the distribution's roles. A refusal leaves the store open.
export function openNixieInstallation(
  store: Store,
  keyRing: KeyRing,
  options: NixieInstallationOptions,
  deps: Pick<NixieHostDeps, 'clock' | 'ids'>,
): Promise<OpenedInstallation<NixieRole> | InstallationRefused> {
  const storePath = options.storePath;

  return openInstallation(store, {
    clock: deps.clock,
    ids: deps.ids,
    keyRing,
    roles: NIXIE_ROLES,
    mode: options.mode,
    ...(options.importedActors === undefined ? {} : { importedActors: options.importedActors }),
    ...(storePath === undefined
      ? {}
      : {
          beforeUpgrade: () => writeUpgradeCopy(store, { dataPath: storePath, clock: deps.clock }),
        }),
  });
}
