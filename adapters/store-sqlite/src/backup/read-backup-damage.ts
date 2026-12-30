import { basename } from 'node:path';
import { match } from 'ts-pattern';
import { formatStoreState } from './format-store-state.ts';
import { readFileDamage } from './read-file-damage.ts';
import type { BackupFiles, RefusedRestore } from './types.ts';

// Why the backup's files can't be restored, or null when both are whole.
export async function readBackupDamage(
  files: BackupFiles,
  dataPath: string,
): Promise<RefusedRestore | null> {
  for (const path of [files.backupData, files.backupKeys]) {
    const damage = await readFileDamage(path);

    if (damage !== null) {
      const state = formatStoreState(dataPath, files.hasLive);

      const [found, next] = match(damage.kind)
        .returnType<readonly [string, string]>()
        .with('damaged', () => ['is damaged', 'Restore another backup'])
        .with('unreadable', () => ["can't be read", 'Put that right, then run the restore again'])
        .exhaustive();

      return {
        kind: 'refused',
        reason: `backup-${damage.kind}`,
        detail: `the ${basename(path)} in ${files.from} ${found}: ${damage.reason}; nothing was restored, and ${state}. ${next}`,
      };
    }
  }

  return null;
}
