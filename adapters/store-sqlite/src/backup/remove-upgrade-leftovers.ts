import { rmSync } from 'node:fs';
import { removePartialCopies } from './remove-partial-copies.ts';
import { removeRestoreLeftovers } from './remove-restore-leftovers.ts';

// A good start ends the upgrade under the writer lock. Keep every complete snapshot intact.
export function removeUpgradeLeftovers(storeNames: readonly string[]): void {
  for (const storePath of new Set(storeNames)) {
    rmSync(`${storePath}.upgrading`, { force: true });
    removePartialCopies(storePath);
    removeRestoreLeftovers(storePath);
  }
}
