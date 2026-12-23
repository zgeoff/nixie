import { existsSync, readdirSync } from 'node:fs';
import { parseSetName } from '@heynixie/backup-set';

// The folder name of each set in the folder nixie shares with the backup job, oldest first. A set
// that was cut short counts, so a folder counts by its name alone.
export function readStagedSets(backupDir: string): string[] {
  return existsSync(backupDir)
    ? readdirSync(backupDir)
        .filter((name) => parseSetName(name) !== null)
        .toSorted()
    : [];
}
