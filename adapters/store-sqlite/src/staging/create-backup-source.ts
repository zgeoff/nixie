import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { SET_FILES } from '@heynixie/backup-set';
import type { Clock, IDSource, KeyRing, Log } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import { createStore } from '@heynixie/storage';
import { Kysely } from 'kysely';
import invariant from 'tiny-invariant';
import { readFileIdentity } from '../backup/read-file-identity.ts';
import { writeFilesCopy } from '../backup/write-files-copy.ts';
import type { KeptFolder } from '../files-folder/count-missing-in-folder.ts';
import { buildSqliteWorkerDialect } from '../sqlite/build-sqlite-worker-dialect.ts';
import { checkStoreCopy } from './check-store-copy.ts';
import { copyStore } from './copy-store.ts';
import { createFolderStaging } from './create-folder-staging.ts';

export interface BackupPlaces {
  readonly dataPath: string;
  readonly keptFolder: Pick<KeptFolder, 'filesDir'>;
  readonly rootKeyPath?: string;
  readonly listKeptFiles?: (
    store: Pick<Store, 'withReadTransaction'>,
  ) => Promise<readonly string[]>;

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
    copyStore: async (folder: string) => {
      const mark = await copyStore(store, { folder, clock: deps.clock, ids: deps.ids });
      const staged = await writeStagedFiles(folder, places);

      return { ...mark, ...staged };
    },
    readLineID: store.readLineID,
    openCopy: (folder: string) =>
      checkStoreCopy(folder, {
        // Beside the store, because it holds the keys and the data in one file.
        storePath: `${places.dataPath}.checking`,
        listKeptFiles: places.listKeptFiles,
        keyRing,
        sample: CHECKED_VALUES,
        ids: deps.ids,
        log: deps.log,
      }),
  };
}

// Read the copied inventory. A concurrent forget can remove a file from both the live inventory
// and disk, even though the snapshot still needs it.
async function writeStagedFiles(folder: string, places: BackupPlaces) {
  const filesDir = places.keptFolder.filesDir;

  if (places.listKeptFiles === undefined) {
    invariant(filesDir === null, 'external files need the inventory reader');

    return { lacksFiles: false, stagedFiles: [] };
  }

  const kept = await readCopiedNames(join(folder, SET_FILES.data), places.listKeptFiles);

  if (filesDir === null) {
    return { lacksFiles: kept.length > 0, stagedFiles: [] };
  }

  invariant(places.rootKeyPath !== undefined, 'external files need the root key path');

  const rootKey = await readFileIdentity(places.rootKeyPath);

  invariant(rootKey !== null, 'the backup must identify the root key to exclude it');

  const target = join(folder, SET_FILES.files);

  await writeFilesCopy(filesDir, target, rootKey, new Set(kept));

  const copied = await readdir(target);

  const names = new Set(copied);

  return { lacksFiles: kept.some((name) => !names.has(name)), stagedFiles: copied };
}

async function readCopiedNames(
  path: string,
  list: NonNullable<BackupPlaces['listKeptFiles']>,
): Promise<readonly string[]> {
  const openReader = () =>
    new Kysely<unknown>({ dialect: buildSqliteWorkerDialect(path, { readonly: true }) });

  const copy = createStore({
    db: openReader(),
    openReader,
    openScratch: () => new Kysely<unknown>({ dialect: buildSqliteWorkerDialect(':memory:') }),
    onCommitHookError: (error) => {
      throw error;
    },
  });

  try {
    return await list(copy);
  } finally {
    await copy.close();
  }
}
