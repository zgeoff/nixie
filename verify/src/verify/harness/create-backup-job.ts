import { join } from 'node:path';
import invariant from 'tiny-invariant';
import type { z } from 'zod';
import { collectShippedSets } from './collect-shipped-sets.ts';
import type { ShippedSets } from './collect-shipped-sets.ts';
import { controlRoutes } from './control-routes.ts';

export interface BackupJobOptions {
  // the backup job's program, which restic must be on the PATH for
  readonly programPath: string;

  // the folder that nixie shares with the job
  readonly backupDir: string;
  readonly filesDir: string;

  // where the two repositories go. A reset of nixie empties it too, because the keys of the last
  // store would refuse those of the next
  readonly storageDir: string;
}

type StoredBackups = z.output<typeof controlRoutes.backups.output>['backups'];

// The backup job, run by hand on two repositories on this disk.
export interface BackupJob {
  // Makes one pass. Broken storage refuses every call, as one that is down does.
  readonly ship: (storage: 'works' | 'broken') => Promise<ShippedSets>;
  readonly list: () => Promise<StoredBackups>;

  // Fetches the backup of the data with this ID into a folder that doesn't exist yet.
  readonly fetch: (snapshotID: string, folder: string) => Promise<void>;
}

const storedBackup = controlRoutes.backups.output.shape.backups.element;

export function createBackupJob(options: BackupJobOptions): BackupJob {
  const run = async (args: readonly string[], restic: string) => {
    const child = Bun.spawn([process.execPath, options.programPath, ...args], {
      env: {
        PATH: process.env['PATH'] ?? '',
        NIXIE_BACKUP_RESTIC: restic,
        NIXIE_BACKUP_DIR: options.backupDir,
        NIXIE_FILES_DIR: options.filesDir,
        NIXIE_BACKUP_DATA_REPOSITORY: join(options.storageDir, 'data'),
        NIXIE_BACKUP_DATA_PASSWORD: 'data-word',
        NIXIE_BACKUP_KEY_REPOSITORY: join(options.storageDir, 'keys'),
        NIXIE_BACKUP_KEY_PASSWORD: 'key-word',
      },
      stdout: 'pipe',
      stderr: 'pipe',
    });

    const [printed, complained, exitCode] = await Promise.all([
      child.stdout.text(),
      child.stderr.text(),
      child.exited,
    ]);

    return { printed, exitCode, said: `${printed}${complained}`.trim() };
  };

  return {
    ship: async (storage) => {
      const restic = storage === 'works' ? 'restic' : 'false';

      const ended = await run(['run'], restic);

      const shipped = collectShippedSets(ended.printed);

      // a set that failed ends the job with 1 too, and nixie hears of it by its receipt
      invariant(
        ended.exitCode === 0 || shipped.failed.length > 0,
        `the backup job failed: ${ended.said}`,
      );

      return shipped;
    },
    list: async () => {
      const ended = await run(['snapshots'], 'restic');

      invariant(ended.exitCode === 0, `the backup job listed nothing: ${ended.said}`);

      const lines = ended.printed.split('\n').filter((line) => line !== '');

      return lines.map((line) => storedBackup.parse(JSON.parse(line)));
    },
    fetch: async (snapshotID, folder) => {
      const ended = await run(['fetch', '--to', folder, '--data-snapshot', snapshotID], 'restic');

      invariant(ended.exitCode === 0, `the backup job fetched nothing: ${ended.said}`);
    },
  };
}
