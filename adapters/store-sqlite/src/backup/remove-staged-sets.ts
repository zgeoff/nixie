import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { removeCutCopies } from '../staging/remove-cut-copies.ts';
import { removeSetFolder } from '../staging/remove-set-folder.ts';
import { readStagedSets } from './read-staged-sets.ts';

// Removes every set in the folder nixie shares with the backup job. Call it under the job's lock.
export async function removeStagedSets(backupDir: string): Promise<void> {
  for (const name of readStagedSets(backupDir)) {
    await removeSetFolder(join(backupDir, name));
  }

  if (existsSync(backupDir)) {
    await removeCutCopies(backupDir);
  }
}
