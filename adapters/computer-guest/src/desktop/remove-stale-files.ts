import { rm } from 'node:fs/promises';

// Removes each file, and a link itself where it dangles. A path that is not there is fine.
export async function removeStaleFiles(paths: readonly string[]): Promise<void> {
  await Promise.all(paths.map((path) => rm(path, { force: true })));
}
