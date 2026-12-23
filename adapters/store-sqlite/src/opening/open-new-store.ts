import { closeSync, openSync } from 'node:fs';
import type { SqliteStoreOptions } from '../open-sqlite-store.ts';
import { openKeyedStore } from './open-keyed-store.ts';
import { openRootKeyRing } from './open-root-key-ring.ts';
import type { OpenedKeyedStore, StoreFiles } from './types.ts';

// Opens an empty store in a new data file, for an install to fill. Refuses any file already at the
// path, because an empty file an interrupted import left looks like a new store.
export function openNewStore(
  files: StoreFiles,
  options: Pick<SqliteStoreOptions, 'onCommitHookError'>,
): Promise<OpenedKeyedStore> {
  const key = openRootKeyRing(files.rootKeyPath);

  if (key.kind === 'refused') {
    return Promise.resolve(key);
  }

  if (!createDataFile(files.dataPath)) {
    return Promise.resolve({
      kind: 'refused',
      reason: 'exists',
      detail: `a file is already at ${files.dataPath}, left by an earlier install or import; move the file aside and check what it holds before you run again`,
    });
  }

  return openKeyedStore(files.dataPath, key.keyRing, options);
}

// False when a file is already at the path.
function createDataFile(dataPath: string): boolean {
  try {
    closeSync(openSync(dataPath, 'wx', 0o600));
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'EEXIST') {
      return false;
    }

    throw error;
  }

  return true;
}
