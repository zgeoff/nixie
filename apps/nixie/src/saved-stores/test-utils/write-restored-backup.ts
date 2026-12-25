import { restoreBackup } from '@heynixie/store-sqlite';
import invariant from 'tiny-invariant';
import { runRestore } from '../../backup/run-restore.ts';
import { systemIDs } from '../../start/system-ids.ts';
import type { BackupPlace } from './write-story-backup.ts';

// Restores the backup over the store of a stopped nixie as nixie restore does.
export async function writeRestoredBackup(place: BackupPlace): Promise<void> {
  const lines: string[] = [];

  const exitCode = await runRestore({
    from: place.folder,
    dataPath: place.dataPath,
    filesDir: null,
    backupDir: null,
    rootKeyPath: null,
    isConfirmed: true,
    sendsBackups: false,
    print: (line) => {
      lines.push(line);
    },
    log: place.log,
    clock: place.clock,
    ids: systemIDs,
    restore: restoreBackup,
  });

  invariant(exitCode === 0, () => `not restored: ${lines.join('; ')}`);
}
