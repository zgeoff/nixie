import { manualClock } from '@heynixie/kernel/test-utils';
import { restoreBackup, writeBackup } from '@heynixie/store-sqlite';
import { openInlineStore, throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import invariant from 'tiny-invariant';
import { runRestore } from '../../backup/run-restore.ts';
import { systemIDs } from '../../start/system-ids.ts';
import type { OldInstall } from './write-old-install.ts';

// Backs up a stopped old installation into folder, which must not exist yet, and restores that
// backup over its store as nixie restore does, so the next start holds all work.
export async function writeRestoredOldInstall(
  old: Pick<OldInstall, 'store' | 'stoppedAtMs'>,
  folder: string,
): Promise<void> {
  const clock = manualClock(old.stoppedAtMs);
  const io = { clock, ids: systemIDs, log: throwHookFailure };

  const store = await openInlineStore(old.store.dataPath, io);

  try {
    const written = await writeBackup(store, {
      ...io,
      dataPath: old.store.dataPath,
      folder,
      filesDir: null,
      backupDir: null,
      rootKeyPath: null,
    });

    invariant(written.kind === 'written', () => `not backed up: ${JSON.stringify(written)}`);
  } finally {
    await store.close();
  }

  const lines: string[] = [];

  const exitCode = await runRestore({
    ...io,
    from: folder,
    dataPath: old.store.dataPath,
    filesDir: null,
    backupDir: null,
    rootKeyPath: null,
    isConfirmed: true,
    print: (line) => {
      lines.push(line);
    },
    restore: restoreBackup,
  });

  invariant(exitCode === 0, () => `not restored: ${lines.join('; ')}`);
}
