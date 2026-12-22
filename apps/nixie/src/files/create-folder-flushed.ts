import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import type { writeFolderFlushed } from './write-folder-flushed.ts';

// Makes the folder and each missing one above it, and resolves once their names are on the disk.
export async function createFolderFlushed(
  path: string,
  flushFolder: typeof writeFolderFlushed,
): Promise<void> {
  const firstMade = await mkdir(path, { recursive: true });

  if (firstMade === undefined) {
    return;
  }

  const top = dirname(resolve(firstMade));
  let parent = dirname(resolve(path));

  await flushFolder(parent);

  while (parent !== top && parent !== dirname(parent)) {
    parent = dirname(parent);

    await flushFolder(parent);
  }
}
