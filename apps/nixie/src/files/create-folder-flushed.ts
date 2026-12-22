import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import type { writeFolderFlushed } from './write-folder-flushed.ts';

// Makes the folder and each missing one above it, and resolves once their names are on the disk. One
// already there gets its name flushed too, because a stopped process may have made it and not done so.
// No name higher up can be missing, because each is flushed before a folder goes in under it.
export async function createFolderFlushed(
  path: string,
  flushFolder: typeof writeFolderFlushed,
): Promise<void> {
  const folder = resolve(path);
  const parent = dirname(folder);

  if (!existsSync(folder)) {
    await createFolderFlushed(parent, flushFolder);
    await mkdir(folder, { recursive: true });
    await flushFolder(parent);

    return;
  }

  try {
    await flushFolder(parent);
  } catch (error) {
    // Someone else made a folder whose parent nixie may not read, and nixie can still use it.
    if (!isRefused(error)) {
      throw error;
    }
  }
}

function isRefused(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'EACCES';
}
