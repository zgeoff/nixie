import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { SET_FILES, parseSetName } from '@heynixie/backup-set';
import { writeFolderFlushed } from '../files-folder/write-folder-flushed.ts';

// Removes every set in the folder nixie shares with the backup job. Call it under the job's lock.
// Each set's marker goes first, so a kill leaves no set that is marked whole and lacks a file.
export async function removeStagedSets(backupDir: string): Promise<void> {
  const names = await readdir(backupDir);

  for (const name of names) {
    if (parseSetName(name) === null) {
      continue;
    }

    const folder = join(backupDir, name);

    await rm(join(folder, SET_FILES.complete), { force: true });
    await writeFolderFlushed(folder);
    await rm(folder, { recursive: true, force: true });
  }
}
