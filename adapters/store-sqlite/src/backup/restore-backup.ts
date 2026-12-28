import { Database } from 'bun:sqlite';
import { existsSync, realpathSync, renameSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { SHARED_FILES } from '@heynixie/backup-set';
import { toErrorFields } from '@heynixie/logger';
import { COPY_MARK_TABLE } from '@heynixie/storage';
import { withFileLock } from '@zgeoff/std/with-file-lock';
import { match } from 'ts-pattern';
import { createFolderFlushed } from '../files-folder/create-folder-flushed.ts';
import { writeFolderFlushed } from '../files-folder/write-folder-flushed.ts';
import { openSqliteStore } from '../open-sqlite-store.ts';
import { openWriterLock } from '../open-writer-lock.ts';
import { restoreStoreCopy } from '../restore-store-copy.ts';
import { COPY_FILES } from '../write-store-copy.ts';
import { buildFailureRefusal } from './build-failure-refusal.ts';
import { buildUnreadableRefusal } from './build-unreadable-refusal.ts';
import { BACKUP_FILES_FOLDER } from './constants.ts';
import { formatShellWord } from './format-shell-word.ts';
import { isInside } from './is-inside.ts';
import { isSystemError } from './is-system-error.ts';
import { parseCopyName } from './parse-copy-name.ts';
import { readEveryByte } from './read-every-byte.ts';
import { readFoldersIssue } from './read-folders-issue.ts';
import { readStagedSets } from './read-staged-sets.ts';
import { removeStagedSets } from './remove-staged-sets.ts';
import type {
  BackupRestoreRequest,
  RestoreProgress,
  RestoreSteps,
  RestoredBackup,
} from './types.ts';
import { writeMissingFiles } from './write-missing-files.ts';
import { writeRestoredStore } from './write-restored-store.ts';

export const RESTORE_STEPS: RestoreSteps = {
  openLock: openWriterLock,
  readBytes: readEveryByte,
  openStore: openSqliteStore,
  restoreCopy: restoreStoreCopy,
  writeMissingFiles,
  removeSets: removeStagedSets,
  moveStore: renameSync,
};

// Unconfirmed, warn about replacing the store with the backup and change nothing.
export async function restoreBackup(
  request: BackupRestoreRequest,
  steps: RestoreSteps = RESTORE_STEPS,
): Promise<RestoredBackup> {
  const progress: RestoreProgress = { isClearingSets: false, restored: null };

  try {
    return await runRestoreSteps(request, steps, progress);
  } catch (error) {
    if (!isSystemError(error)) {
      throw error;
    }

    if (progress.restored !== null) {
      request.log('restore.cleanup_failed', { ...toErrorFields(error) }, 'warn');

      return progress.restored;
    }

    return buildFailureRefusal({
      request,
      progress,
      error,
      hasStore: existsSync(request.dataPath),
    });
  }
}

async function runRestoreSteps(
  request: BackupRestoreRequest,
  steps: RestoreSteps,
  progress: RestoreProgress,
): Promise<RestoredBackup> {
  const from = resolve(request.from);
  const backupData = join(from, COPY_FILES.data);
  const backupKeys = join(from, COPY_FILES.apart);
  const hasLive = existsSync(request.dataPath);

  // A folder that this user may not enter looks as if it held nothing.
  const accessIssue = readAccessIssue(backupData);

  if (accessIssue !== null) {
    return buildUnreadableRefusal({
      what: `the backup in ${from}`,
      reason: accessIssue,
      dataPath: request.dataPath,
      hasLive,
    });
  }

  // A symlink may name a .partial folder by another name.
  if (
    from.endsWith('.partial') ||
    !existsSync(backupData) ||
    realpathSync(from).endsWith('.partial')
  ) {
    return {
      kind: 'refused',
      reason: 'no-backup',
      detail: `${from} holds no whole backup; name the folder that nixie backup wrote`,
    };
  }

  const hasKeys = existsSync(backupKeys);

  if (!hasKeys && !(hasLive && probeEarlierUpgrade(request.dataPath, from, backupData))) {
    return {
      kind: 'refused',
      reason: 'no-keys',
      detail: `${from} holds no ${COPY_FILES.apart}; name a folder that nixie backup wrote`,
    };
  }

  const backupFiles = join(from, BACKUP_FILES_FOLDER);
  const hasFiles = existsSync(backupFiles);

  if (hasFiles && request.filesDir === null) {
    return {
      kind: 'refused',
      reason: 'no-files-dir',
      detail: `${from} holds files, and NIXIE_FILES_DIR is unset; set NIXIE_FILES_DIR to the folder nixie start keeps its files in, then run the restore again`,
    };
  }

  if (hasFiles && request.filesDir !== null && probeIsNotFolder(request.filesDir)) {
    return {
      kind: 'refused',
      reason: 'files-dir-not-folder',
      detail: `NIXIE_FILES_DIR names ${request.filesDir}, which is not a folder; set NIXIE_FILES_DIR to the folder nixie start keeps its files in, then run the restore again`,
    };
  }

  const backupDir = request.backupDir;

  if (backupDir !== null && probeIsNotFolder(backupDir)) {
    return {
      kind: 'refused',
      reason: 'backup-dir-not-folder',
      detail: `NIXIE_BACKUP_DIR names ${backupDir}, which is not a folder; set NIXIE_BACKUP_DIR to the folder nixie shares with the backup job, then run the restore again`,
    };
  }

  const foldersIssue = readFoldersIssue({
    filesDir: request.filesDir,
    backupDir,
    dataPath: request.dataPath,
    rootKeyPath: request.rootKeyPath,
    requestCopiesDir: null,
    sources: hasFiles ? [{ name: "the backup's files folder", path: backupFiles }] : [],
  });

  if (foldersIssue !== null) {
    return { kind: 'refused', ...foldersIssue };
  }

  if (
    backupDir !== null &&
    existsSync(backupDir) &&
    isInside(realpathSync(from), realpathSync(backupDir))
  ) {
    return {
      kind: 'refused',
      reason: 'backup-in-shared-folder',
      detail: `${from} is in ${backupDir}, which the restore clears of what waits for the backup job; copy the folder out of it, then restore the copy`,
    };
  }

  const filesCopy =
    hasFiles && request.filesDir !== null ? { from: backupFiles, to: request.filesDir } : null;

  if (hasKeys) {
    const warning = hasLive
      ? `warning: the restore replaces the store at ${request.dataPath} with the backup in ${from}, and what nixie wrote since the backup is lost; anything you forgot after the backup can come back`
      : `warning: there is no store at ${request.dataPath}, so the restore uses the keys in the backup, and anything you forgot after the backup can come back`;

    request.warn(warning);
  } else {
    request.warn(
      `warning: the restore replaces the store at ${request.dataPath} with an older upgrade copy and loses later writes. It uses only the keys this store still has and starts held`,
    );
  }

  if (filesCopy !== null) {
    request.warn(
      `the restore adds each file in ${filesCopy.from} that ${filesCopy.to} lacks, and replaces or removes none there`,
    );
  }

  const stagedSets = backupDir === null ? [] : readStagedSets(backupDir);

  if (stagedSets.length > 0) {
    request.warn(
      `warning: the restore removes ${stagedSets.join(', ')} from ${backupDir}, with all that is in them; move out any that you want to keep`,
    );
  }

  if (!request.isConfirmed) {
    return {
      kind: 'refused',
      reason: 'unconfirmed',
      detail: `to restore, run nixie restore --from ${formatShellWord(from)} --yes`,
    };
  }

  const lock = steps.openLock(request.dataPath);

  if (lock.kind !== 'held') {
    const detail =
      lock.kind === 'locked'
        ? `nixie runs on ${request.dataPath}, or a backup or another restore holds it; stop nixie first`
        : `${request.dataPath}: ${lock.reason}; nothing was changed. Put that right, such as by making room on a full disk or letting this user write to the store's folder, then run the restore again`;

    return { kind: 'refused', reason: `store-${lock.kind}`, detail };
  }

  try {
    const write = () =>
      writeRestoredStore({
        request,
        steps,
        progress,
        lock,
        files: {
          from,
          backupData,
          backupKeys: hasKeys ? backupKeys : null,
          hasLive,
          filesCopy,
        },
      });

    return await (backupDir === null ? write() : writeUnderJobLock(backupDir, write));
  } finally {
    lock.release();
  }
}

// Why the file system won't say whether the file is there, or null when it does.
function readAccessIssue(path: string): string | null {
  try {
    statSync(path, { throwIfNoEntry: false });

    return null;
  } catch (error) {
    if (!isSystemError(error)) {
      throw error;
    }

    // A path through a file leads to no backup, whoever reads it.
    return 'code' in error && error.code === 'ENOTDIR' ? null : error.message;
  }
}

// Only older upgrade copies lost their keys after a successful start. The join checks
// the history and rejects a paired mark again on the actual data it restores.
function probeEarlierUpgrade(dataPath: string, from: string, data: string): boolean {
  const folder = realpathSync(from);

  if (
    dirname(folder) !== realpathSync(dirname(dataPath)) ||
    parseCopyName(basename(dataPath), basename(folder)) === null
  ) {
    return false;
  }

  try {
    const copy = new Database(data, { readonly: true });

    try {
      return (
        copy
          .query(
            "select count(*) from pragma_table_info(?) having group_concat(name) = 'copy_id,taken_at_ms,seq,lines'",
          )
          .get(COPY_MARK_TABLE) !== null
      );
    } finally {
      copy.close();
    }
  } catch (error) {
    if (!isSystemError(error)) {
      throw error;
    }

    return false;
  }
}

// A missing folder is fine: the restore makes it.
function probeIsNotFolder(path: string): boolean {
  return existsSync(path) && !statSync(path).isDirectory();
}

// Holds off the backup job while the restore changes the store and the sets the job reads.
async function writeUnderJobLock(
  backupDir: string,
  write: () => Promise<RestoredBackup>,
): Promise<RestoredBackup> {
  await createFolderFlushed(backupDir, writeFolderFlushed);

  const locked = await withFileLock(join(backupDir, SHARED_FILES.lock), write);

  return match(locked)
    .with({ kind: 'ran' }, (ran) => ran.value)
    .with({ kind: 'busy' }, () => ({
      kind: 'refused' as const,
      reason: 'job-running',
      detail: `the backup job works in ${backupDir}; wait until it ends or stop it, then run the restore again`,
    }))
    .exhaustive();
}
