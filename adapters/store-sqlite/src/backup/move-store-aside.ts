import { existsSync, renameSync } from 'node:fs';

// Gives a damaged store and its log another name in the same folder, runs the swap, and returns that
// name. When a step fails, it gives them their own names back. The log goes first, because a restore
// onto a path with no store deletes a log that is there.
export function moveStoreAside(storePath: string, atMs: number, swap: () => void): string {
  const aside = `${storePath}.damaged-${String(atMs)}`;

  try {
    renameStoreFiles(storePath, aside);
    swap();
  } catch (error) {
    renameStoreFiles(aside, storePath);
    throw error;
  }

  return aside;
}

function renameStoreFiles(from: string, to: string): void {
  for (const suffix of ['-wal', '-shm', '']) {
    if (existsSync(`${from}${suffix}`)) {
      renameSync(`${from}${suffix}`, `${to}${suffix}`);
    }
  }
}
