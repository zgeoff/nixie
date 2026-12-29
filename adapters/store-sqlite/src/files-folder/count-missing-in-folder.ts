import { readdir } from 'node:fs/promises';
import { countMissingFiles } from './count-missing-files.ts';
import type { MissingFiles } from './count-missing-files.ts';

export interface KeptFolder {
  // null when no folder is set.
  readonly filesDir: string | null;

  // The name of each file that nixie keeps in a folder.
  readonly listKept: () => Promise<readonly string[]>;
}

// Counts the kept files that the folder lacks.
export function countMissingInFolder(
  folder: KeptFolder,
  available: readonly string[] = [],
): Promise<MissingFiles> {
  return countMissingFiles(folder.listKept, async () => [
    ...(await listFileNames(folder.filesDir)),
    ...available,
  ]);
}

// None for a folder that isn't there or can't be read, so its files count as missing.
async function listFileNames(folder: string | null): Promise<readonly string[]> {
  if (folder === null) {
    return [];
  }

  try {
    const entries = await readdir(folder, { withFileTypes: true });

    return entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
  } catch {
    return [];
  }
}
