import type { Clock, IDSource, KeyRing, Log } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import { countMissingInFolder } from '../files-folder/count-missing-in-folder.ts';
import type { KeptFolder } from '../files-folder/count-missing-in-folder.ts';
import { checkStoreCopy } from './check-store-copy.ts';
import { copyStore } from './copy-store.ts';
import { createFolderStaging } from './create-folder-staging.ts';

export interface BackupPlaces {
  readonly dataPath: string;
  readonly keptFolder: KeptFolder;

  // The folder that the backup job reads, and how often a set goes there.
  readonly backup: { readonly folder: string; readonly everyMs: number };
}

export interface BackupSourceDeps {
  readonly clock: Clock;
  readonly ids: IDSource;
  readonly log: Log;
}

// How many sealed values the check of a fetched copy opens.
const CHECKED_VALUES = 20;

// What a distribution's backups reach the store and the disk through.
export function createBackupSource(
  store: Store,
  keyRing: KeyRing,
  places: BackupPlaces,
  deps: BackupSourceDeps,
) {
  return {
    everyMs: places.backup.everyMs,
    staging: createFolderStaging({ folder: places.backup.folder }),
    copyStore: (folder: string) => copyStore(store, { folder, clock: deps.clock, ids: deps.ids }),
    probeLacksFiles: async () => {
      const counted = await countMissingInFolder(places.keptFolder);

      return counted.missing > 0;
    },
    readLineID: store.readLineID,
    openCopy: (folder: string) =>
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
