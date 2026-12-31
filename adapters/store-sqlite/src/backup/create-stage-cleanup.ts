import type { Log } from '@heynixie/kernel';
import { toErrorFields } from '@heynixie/logger';
import { isSystemError } from './is-system-error.ts';
import { readStoreNames } from './read-store-names.ts';
import { removeRestoreStages } from './remove-restore-stages.ts';

// Returns what clears a cut restore's folders. Call this while the store is newly opened, so that a
// symlink moved to another store during the start can't lead to that store's folders, and call what
// it returns after a good start, under the writer lock. A folder it can't remove stops nothing.
export function createStageCleanup(
  dataPath: string,
  protectedPaths: readonly (string | null)[],
  log: Log,
): () => void {
  const storeNames = readStoreNames(dataPath);

  return () => {
    try {
      for (const storePath of new Set(storeNames)) {
        removeRestoreStages(storePath, [...storeNames, ...protectedPaths]);
      }
    } catch (error) {
      if (!isSystemError(error)) {
        throw error;
      }

      log('store.restore_stage_kept', { ...toErrorFields(error) }, 'warn');
    }
  };
}
