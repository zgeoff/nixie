import { existsSync, readdirSync } from 'node:fs';
import { parseSetName } from '@heynixie/backup-set';

// The folder name of each set in the folder nixie shares with the backup job, oldest first. A set
// that was cut short counts, so a folder counts by its name alone. A
// symlink never does, because its files may belong to something else.
export function readStagedSets(backupDir: string): string[] {
  return existsSync(backupDir)
    ? readdirSync(backupDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && parseSetName(entry.name) !== null)
        .map((entry) => entry.name)
        .toSorted()
    : [];
}
