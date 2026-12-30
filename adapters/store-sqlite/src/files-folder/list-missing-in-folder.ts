import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import type { BackupFilesReport } from '@heynixie/contract/host';
import { toSettledResult } from '@zgeoff/std';
import { listMissingFiles } from './list-missing-files.ts';
import type { KeptFile } from './list-missing-files.ts';

export interface KeptFolder {
  // null when no folder is set.
  readonly filesDir: string | null;

  readonly listKept: () => Promise<readonly KeptFile[]>;
}

// Lists the kept files that the folder lacks, or holds at another size.
export function listMissingInFolder(folder: KeptFolder): Promise<BackupFilesReport> {
  return listMissingFiles(folder.listKept, (kept) => listWholeFiles(folder.filesDir, kept));
}

async function listWholeFiles(
  folder: string | null,
  kept: readonly KeptFile[],
): Promise<readonly string[]> {
  if (folder === null) {
    return [];
  }

  const names: string[] = [];

  for (const file of kept) {
    const entry = await toSettledResult(lstat(join(folder, file.name)));

    if (
      entry.status === 'fulfilled' &&
      entry.value.isFile() &&
      entry.value.size === file.sealedBytes
    ) {
      names.push(file.name);
    }
  }

  return names;
}
