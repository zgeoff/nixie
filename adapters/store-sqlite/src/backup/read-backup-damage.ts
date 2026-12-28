import { basename } from 'node:path';
import { buildUnreadableRefusal } from './build-unreadable-refusal.ts';
import { formatStoreState } from './format-store-state.ts';
import { readFileDamage } from './read-file-damage.ts';
import type { BackupFiles, RefusedRestore } from './types.ts';

// Why the backup's files can't be restored, or null when both are whole.
export async function readBackupDamage(
  files: BackupFiles,
  dataPath: string,
): Promise<RefusedRestore | null> {
  const paths =
    files.backupKeys === null ? [files.backupData] : [files.backupData, files.backupKeys];

  for (const path of paths) {
    const damage = await readFileDamage(path);

    const what = `the ${basename(path)} in ${files.from}`;

    if (damage?.kind === 'unreadable') {
      return buildUnreadableRefusal({
        what,
        reason: damage.reason,
        dataPath,
        hasLive: files.hasLive,
      });
    }

    if (damage !== null) {
      const state = formatStoreState(dataPath, files.hasLive);

      return {
        kind: 'refused',
        reason: 'backup-damaged',
        detail: `${what} is damaged: ${damage.reason}; nothing was restored, and ${state}. Restore another backup`,
      };
    }
  }

  return null;
}
