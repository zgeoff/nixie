import { closeSync, lstatSync, openSync } from 'node:fs';
import type { SqliteStoreOptions } from '../open-sqlite-store.ts';
import { openKeyedStore } from './open-keyed-store.ts';
import { openRootKeyRing } from './open-root-key-ring.ts';
import type { OpenedKeyedStore, StoreFiles } from './types.ts';

// Opens an empty store in a new data file, for an install to fill. Refuses any file already at the
// path, because an empty file an interrupted install left looks like a new store.
export function openNewStore(
  files: StoreFiles,
  options: Pick<SqliteStoreOptions, 'log'>,
): Promise<OpenedKeyedStore> {
  const key = openRootKeyRing(files.rootKeyPath);

  if (key.kind === 'refused') {
    return Promise.resolve(key);
  }

  const refusal = createDataFile(files.dataPath);

  if (refusal !== null) {
    return Promise.resolve(refusal);
  }

  return openKeyedStore(files.dataPath, key, options);
}

function createDataFile(dataPath: string): Extract<OpenedKeyedStore, { kind: 'refused' }> | null {
  try {
    for (const suffix of ['-wal', '-journal', '-shm']) {
      if (lstatSync(dataPath + suffix, { throwIfNoEntry: false }) !== undefined) {
        return {
          kind: 'refused',
          reason: 'exists',
          detail:
            'SQLite files already exist beside the data path. Keep them with the original store and install at a new path',
        };
      }
    }

    closeSync(openSync(dataPath, 'wx', 0o600));
  } catch (error) {
    if (!(error instanceof Error)) {
      throw error;
    }

    if ('code' in error && error.code === 'EEXIST') {
      return {
        kind: 'refused',
        reason: 'exists',
        detail: `a file is already at ${dataPath}. If nixie already runs from this path, keep using that installation. To start an existing store, run nixie start with its original root key. For a fresh install, keep the file and choose a new path`,
      };
    }

    return { kind: 'refused', reason: 'unwritable', detail: error.message };
  }

  return null;
}
