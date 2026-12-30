import { existsSync, renameSync } from 'node:fs';

// Gives a damaged store and its log another name in the same folder, and returns that name. The log
// goes first, because a restore onto a path with no store deletes a log that is there.
export function moveStoreAside(storePath: string, atMs: number): string {
  const aside = `${storePath}.damaged-${String(atMs)}`;

  for (const suffix of ['-wal', '-shm', '']) {
    if (existsSync(`${storePath}${suffix}`)) {
      renameSync(`${storePath}${suffix}`, `${aside}${suffix}`);
    }
  }

  return aside;
}
