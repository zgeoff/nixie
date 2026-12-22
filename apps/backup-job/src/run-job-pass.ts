import { join } from 'node:path';
import type { BackupReceipt, RestoreCheckOutcome } from '@heynixie/wire/backup';
import {
  backupSetFiles,
  backupSetLayout,
  formatBackupFile,
  readBackupSets,
} from '@heynixie/wire/backup';
import type { FetchFiles } from './fetch/run-backup-fetch';
import type { JobFiles } from './local-job-files';
import type { JobConfig } from './parse-job-config';
import { probeSetBelowFloor } from './probe-set-below-floor';
import type { BackupRepos } from './publish/publish-backup-set';
import { publishBackupSet } from './publish/publish-backup-set';
import { runRestoreCheckFetch } from './restore-check/run-restore-check-fetch';

export type JobPass =
  | {
      readonly status: 'ran';
      readonly receipts: readonly BackupReceipt[];

      // null: nixie asked for no restore check
      readonly restoreCheck: RestoreCheckOutcome | null;
    }
  | { readonly status: 'locked' };

export interface JobPassOptions {
  // stamps each receipt and each restore check outcome
  readonly now: () => number;

  // the files that a restore check copies; null or absent: the pass runs no restore check
  readonly fetchFiles?: FetchFiles | null;
}

type PassConfig = Pick<JobConfig, 'stagingDir' | 'retention'>;

// Each pass keeps only its own key snapshot, so 2 passes at once could each forget the other's and
// leave the key repo with none. A pass holds the staging lock from its listing to its last receipt,
// and a restore check's fetch runs under that lock too.
export async function runJobPass(
  config: PassConfig,
  repos: BackupRepos,
  files: JobFiles,
  options: JobPassOptions,
): Promise<JobPass> {
  const now = options.now;
  const fetchFiles = options.fetchFiles ?? null;
  const lockPath = join(config.stagingDir, backupSetLayout.jobLock);

  const isWritten = await files
    .writeFile(lockPath, '')
    .then(() => true)
    .catch((error: unknown) => {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        return false;
      }

      throw error;
    });

  if (!isWritten) {
    return { status: 'ran', receipts: [], restoreCheck: null };
  }

  const lock = files.claimFileLock(lockPath, 'exclusive');

  if (lock === null) {
    return { status: 'locked' };
  }

  try {
    const receipts = await publishStagedSets(config, repos, files, now);

    const restoreCheck =
      fetchFiles === null
        ? null
        : await runRestoreCheckFetch({
            stagingDir: config.stagingDir,
            repos,
            files,
            fetchFiles,
            now,
          });

    return { status: 'ran', receipts, restoreCheck };
  } finally {
    lock.release();
  }
}

// nixie stages one set at a time and writes each one's marker last, so a set with no marker is
// either still copying or one a crash stopped, and the job ships neither. Sets ship in sequence
// order, so the newest key snapshot is always the newest set's.
async function publishStagedSets(
  config: PassConfig,
  repos: BackupRepos,
  files: JobFiles,
  now: () => number,
): Promise<readonly BackupReceipt[]> {
  const sets = await readBackupSets(files, config.stagingDir);

  const receipts: BackupReceipt[] = [];

  for (const set of sets.filter((entry) => entry.hasMarker && !entry.hasReceipt)) {
    // A finished erasure may have deleted keys that this set copied, so nixie withdraws the set and
    // stages a new one, and the job leaves it alone.
    const isBelowFloor = await probeSetBelowFloor(files, config.stagingDir, set);

    if (isBelowFloor) {
      continue;
    }

    const receipt = await publishBackupSet(repos, config, files, {
      set,
      probeIsWithdrawn: () => probeSetBelowFloor(files, config.stagingDir, set),
      now,
    });

    if (receipt === null) {
      continue;
    }

    await writeReceipt(files, set.directory, receipt);
    await removeCopies(files, set.directory);

    receipts.push(receipt);
  }

  return receipts;
}

async function writeReceipt(
  files: JobFiles,
  directory: string,
  receipt: BackupReceipt,
): Promise<void> {
  const path = join(directory, backupSetLayout.receipt);
  const partial = `${path}.partial`;

  await files.writeFile(partial, formatBackupFile(receipt));
  await files.writeToDisk(partial);
  await files.renameFile(partial, path);

  await writeSetDirectoryToDisk(files, directory);
}

// nixie records a receipt and removes its set as soon as the receipt is in place, so the set's
// directory can be gone by then, and nixie then holds the receipt already.
async function writeSetDirectoryToDisk(files: JobFiles, directory: string): Promise<void> {
  try {
    await files.writeToDisk(directory);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return;
    }

    throw error;
  }
}

async function removeCopies(files: JobFiles, directory: string): Promise<void> {
  for (const file of backupSetFiles) {
    await files.removeFile(join(directory, file));
  }

  await writeSetDirectoryToDisk(files, directory);
}
