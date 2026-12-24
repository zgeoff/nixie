import type { BackupsOptions } from '@heynixie/backups';
import type { KeyRing } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import {
  checkStoreCopy,
  copyStore,
  countMissingInFolder,
  createFolderStaging,
} from '@heynixie/store-sqlite';
import type { KeptFolder } from '@heynixie/store-sqlite';
import type { NixieHostDeps } from './build-nixie.ts';
import type { NixieSettings } from './pick-nixie-settings.ts';

export type NixieBackups = Omit<BackupsOptions, 'clock' | 'listKeptFiles'>;

export interface BackupPlaces {
  readonly dataPath: string;
  readonly keptFolder: KeptFolder;
  readonly backup: NonNullable<NixieSettings['backup']>;
}

// How many sealed values the check of a fetched copy opens.
const CHECKED_VALUES = 20;

// What the backups feature reaches the store and the disk through.
export function openNixieBackups(
  store: Store,
  keyRing: KeyRing,
  places: BackupPlaces,
  deps: Pick<NixieHostDeps, 'clock' | 'ids' | 'log'>,
): NixieBackups {
  return {
    everyMs: places.backup.everyMs,
    staging: createFolderStaging({ folder: places.backup.folder }),
    copyStore: (folder) => copyStore(store, { folder, clock: deps.clock, ids: deps.ids }),
    probeLacksFiles: async () => {
      const counted = await countMissingInFolder(places.keptFolder);

      return counted.missing > 0;
    },
    readLineID: store.readLineID,
    openCopy: (folder) =>
      checkStoreCopy(folder, {
        // Beside the store, because it holds the keys and the data in one file.
        storePath: `${places.dataPath}.checking`,
        keyRing,
        sample: CHECKED_VALUES,
        ids: deps.ids,
        log: deps.log,
      }),
  };
}
