import { renameSync } from 'node:fs';
import {
  COPY_FILES,
  openSqliteStore,
  openWriterLock,
  restoreStoreCopy,
  writeStoreCopy,
} from '@heynixie/store-sqlite';
import invariant from 'tiny-invariant';
import { runRestore } from '../../backup/run-restore.ts';
import { writeMissingFiles } from '../../backup/write-missing-files.ts';
import { systemIDs } from '../../start/system-ids.ts';
import type { BackupPlace } from './write-story-backup.ts';

// Restores the backup over the store of a stopped nixie as nixie restore does.
export async function writeRestoredBackup(place: BackupPlace): Promise<void> {
  const lines: string[] = [];

  const exitCode = await runRestore({
    from: place.folder,
    dataPath: place.dataPath,
    filesDir: null,
    isConfirmed: true,
    print: (line) => {
      lines.push(line);
    },
    log: place.log,
    clock: place.clock,
    ids: systemIDs,
    openLock: openWriterLock,
    openStore: openSqliteStore,
    writeCopy: writeStoreCopy,
    restoreCopy: restoreStoreCopy,
    copyFiles: COPY_FILES,
    writeMissingFiles,
    moveStore: renameSync,
  });

  invariant(exitCode === 0, () => `not restored: ${lines.join('; ')}`);
}
