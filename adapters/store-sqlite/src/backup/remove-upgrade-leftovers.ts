import { rmSync } from 'node:fs';
import { RESTORE_KEYS_SUFFIX, RESTORING_SUFFIX } from './constants.ts';
import { removePartialCopies } from './remove-partial-copies.ts';

// A good start ends the upgrade under the writer lock. Keep every complete snapshot intact.
export function removeUpgradeLeftovers(storeNames: readonly string[]): void {
  for (const storePath of new Set(storeNames)) {
    rmSync(`${storePath}.upgrading`, { force: true });
    removePartialCopies(storePath);
    removeRestoreLeftovers(storePath);
  }
}

function removeRestoreLeftovers(storePath: string): void {
  for (const suffix of [
    RESTORE_KEYS_SUFFIX,
    `${RESTORE_KEYS_SUFFIX}.partial`,
    RESTORING_SUFFIX,
    `${RESTORING_SUFFIX}.partial`,
    `${RESTORING_SUFFIX}.partial-wal`,
    `${RESTORING_SUFFIX}.partial-shm`,
  ]) {
    rmSync(`${storePath}${suffix}`, { recursive: true, force: true });
  }
}
