import { rmSync } from 'node:fs';
import { removePartialCopies } from './remove-partial-copies.ts';
import { removeRestoreStages } from './remove-restore-stages.ts';

// A good start ends the upgrade under the writer lock. Keep every complete snapshot intact.
export function removeUpgradeLeftovers(
  storeNames: readonly string[],
  protectedPaths: readonly (string | null)[],
): void {
  for (const storePath of new Set(storeNames)) {
    rmSync(`${storePath}.upgrading`, { force: true });
    removePartialCopies(storePath);
    removeRestoreStages(storePath, protectedPaths);
  }
}
