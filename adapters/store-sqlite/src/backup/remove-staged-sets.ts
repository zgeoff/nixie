import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { SET_FILES } from '@heynixie/backup-set';
import { writeFolderFlushed } from '../files-folder/write-folder-flushed.ts';
import { readStagedSets } from './read-staged-sets.ts';

// Removes every set in the folder nixie shares with the backup job. Call it under the job's lock.
// Each set's marker goes first, so a kill leaves no set that is marked whole and lacks a file.
export async function removeStagedSets(backupDir: string): Promise<void> {
  for (const name of readStagedSets(backupDir)) {
    const folder = join(backupDir, name);

    await rm(join(folder, SET_FILES.complete), { force: true });
    await writeFolderFlushed(folder);
    await rm(folder, { recursive: true, force: true });
  }
}
