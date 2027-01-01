import { realpathSync, statSync } from 'node:fs';
import { readStoreRefusal } from '@heynixie/kernel';
import { isSystemError } from '../backup/is-system-error.ts';
import type { OpenStore, ReportedStoreOptions } from '../open-reported-store.ts';
import { isDamageError } from '../sqlite/is-damage-error.ts';
import { isLockError } from '../sqlite/is-lock-error.ts';
import { readStoreFile } from './read-store-file.ts';

type CheckedFile =
  | { readonly kind: 'checked'; readonly probeUnchanged: (realPath: string) => boolean }
  | Exclude<OpenStore, { kind: 'opened' }>;

// Check the file before creating the writer lock. Under the lock, check that the store and
// its log still describe the same snapshot before allowing SQLite to recover either one.
export async function readInstalledFile(
  path: string,
  installation: NonNullable<ReportedStoreOptions['installation']>,
  busyTimeoutMs: number | undefined,
): Promise<CheckedFile> {
  try {
    const realPath = realpathSync(path);
    const before = readIdentity(realPath);

    const refusal = await readStoreFile(
      realPath,
      (store) => readStoreRefusal(store, installation.features, installation.keyRing),
      { busyTimeoutMs },
    );

    if (refusal !== null) {
      return refusal;
    }

    return {
      kind: 'checked',
      probeUnchanged: (locked) => {
        try {
          return locked === realPath && Bun.deepEquals(before, readIdentity(locked));
        } catch (error) {
          if (!isSystemError(error)) {
            throw error;
          }

          return false;
        }
      },
    };
  } catch (error) {
    if (isLockError(error)) {
      return { kind: 'locked', path };
    }

    if (!isSystemError(error)) {
      throw error;
    }

    return {
      kind: 'unreadable',
      path,
      reason:
        'nixie could not read the store. Keep the original and check the data path and its permissions',
      ...(isDamageError(error) ? { isDamaged: true } : {}),
    };
  }
}

function readIdentity(realPath: string) {
  return ['', '-wal', '-journal'].map((suffix) => {
    const stats = statSync(realPath + suffix, { bigint: true, throwIfNoEntry: false });

    return stats === undefined ? null : [stats.dev, stats.ino, stats.size, stats.ctimeNs];
  });
}
