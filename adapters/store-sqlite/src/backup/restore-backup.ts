import { existsSync, lstatSync, realpathSync, renameSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readStoreRefusal } from '@heynixie/kernel';
import { toErrorFields } from '@heynixie/logger';
import { openSqliteStore } from '../open-sqlite-store.ts';
import { openWriterLock } from '../open-writer-lock.ts';
import type { WriterLock } from '../open-writer-lock.ts';
import { readInstalledFile } from '../opening/read-installed-file.ts';
import { readStoreFile } from '../opening/read-store-file.ts';
import { restoreStoreCopy } from '../restore-store-copy.ts';
import { COPY_FILES } from '../write-store-copy.ts';
import { buildLiveRefusal } from './build-live-refusal.ts';
import { BACKUP_FILES_FOLDER } from './constants.ts';
import { formatStoreState } from './format-store-state.ts';
import { isInside } from './is-inside.ts';
import { isSystemError } from './is-system-error.ts';
import { readBackupDamage } from './read-backup-damage.ts';
import { resolveRealPath } from './resolve-real-path.ts';
import type {
  BackupRestoreRequest,
  RefusedRestore,
  RestoreProgress,
  RestoreSteps,
  RestoredBackup,
} from './types.ts';
import { writeMissingFiles } from './write-missing-files.ts';
import { writeRestoredStore } from './write-restored-store.ts';

export const RESTORE_STEPS: RestoreSteps = {
  openLock: openWriterLock,
  openStore: openSqliteStore,
  restoreCopy: restoreStoreCopy,
  writeMissingFiles,
  moveStore: renameSync,
};

// Unconfirmed, warn about replacing the store with the backup and change nothing.
export async function restoreBackup(
  request: BackupRestoreRequest,
  steps: RestoreSteps = RESTORE_STEPS,
): Promise<RestoredBackup> {
  const progress: RestoreProgress = { restored: null };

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

    const state = formatStoreState(request.dataPath, existsSync(request.dataPath));

    return {
      kind: 'refused',
      reason: 'restore-failed',
      detail: `${error.message}; ${state}. Put that right, then run the restore again`,
    };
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

  // A symlink may name a .partial folder by another name.
  if (
    from.endsWith('.partial') ||
    statSync(backupData, { throwIfNoEntry: false }) === undefined ||
    realpathSync(from).endsWith('.partial')
  ) {
    return {
      kind: 'refused',
      reason: 'no-backup',
      detail: `${from} holds no whole backup; name the folder that nixie backup wrote`,
    };
  }

  if (!existsSync(backupKeys)) {
    return {
      kind: 'refused',
      reason: 'no-keys',
      detail: `${from} holds no ${COPY_FILES.apart}; name a folder that nixie backup wrote`,
    };
  }

  const backupFiles = join(from, BACKUP_FILES_FOLDER);
  const filesEntry = lstatSync(backupFiles, { throwIfNoEntry: false });
  const hasFiles = filesEntry?.isDirectory() === true;

  if (filesEntry !== undefined && !hasFiles) {
    return {
      kind: 'refused',
      reason: 'files-not-folder',
      detail: `${backupFiles} is a link or a file, where nixie backup writes a folder; put the backup's own files folder there, or remove it to restore without its files`,
    };
  }

  if (hasFiles && request.filesDir === null) {
    return {
      kind: 'refused',
      reason: 'no-files-dir',
      detail: `${from} holds files, and NIXIE_FILES_DIR is unset; set NIXIE_FILES_DIR to the folder nixie start keeps its files in, then run the restore again`,
    };
  }

  if (request.filesDir !== null && probeIsNotFolder(request.filesDir)) {
    return {
      kind: 'refused',
      reason: 'files-dir-not-folder',
      detail: `NIXIE_FILES_DIR names ${request.filesDir}, which is not a folder; set NIXIE_FILES_DIR to the folder nixie start keeps its files in, then run the restore again`,
    };
  }

  const filesCopy =
    hasFiles && request.filesDir !== null ? { from: backupFiles, to: request.filesDir } : null;

  const warning = hasLive
    ? `warning: the restore replaces the store at ${request.dataPath} with the backup in ${from}, and what nixie wrote since the backup is lost; anything you forgot after the backup can come back`
    : `warning: there is no store at ${request.dataPath}, so the restore replaces nothing; anything you forgot after the backup can come back`;

  request.warn(warning);

  if (filesCopy !== null) {
    request.warn(
      `the restore copies files referenced by the snapshot from ${filesCopy.from} to ${filesCopy.to} where they are missing. It leaves existing files in place`,
    );
  }

  if (!request.isConfirmed) {
    const quoted = `'${from.replaceAll("'", String.raw`'\''`)}'`;

    return {
      kind: 'refused',
      reason: 'unconfirmed',
      detail: `to restore, run nixie restore --from ${quoted} --yes`,
    };
  }

  const destination = resolveRealPath(request.dataPath);
  const source = realpathSync(from);
  const rootKey = request.rootKeyPath === null ? null : resolveRealPath(request.rootKeyPath);
  const attachments = filesCopy === null ? null : resolveRealPath(filesCopy.to);

  const protectedFiles = new Set([rootKey, realpathSync(backupData), realpathSync(backupKeys)]);

  if (
    isInside(destination, source) ||
    (attachments !== null && isInside(attachments, source)) ||
    ['', '-wal', '-shm', '-journal', '-lock'].some((suffix) =>
      protectedFiles.has(resolveRealPath(destination + suffix)),
    )
  ) {
    return {
      kind: 'refused',
      reason: 'restore-failed',
      detail:
        'Keep the store and its files separate from the backup and the root key. Check the destination paths before restoring',
    };
  }

  const files = { from, backupData, backupKeys, hasLive, filesCopy };

  const damage = await readBackupDamage(files, request.dataPath);

  if (damage !== null) {
    return damage;
  }

  const refusal = await readStoreFile(backupData, (store) =>
    readStoreRefusal(store, { features: request.features, roles: request.roles }),
  );

  if (refusal !== null) {
    return refusal.reason === 'key'
      ? {
          kind: 'refused',
          reason: 'key',
          detail: 'the backup is missing its root key check. Restore another backup',
        }
      : refusal;
  }

  const checked = hasLive
    ? await readInstalledFile(request.dataPath, {
        features: request.features,
        roles: request.roles,
        isReplacing: true,
      })
    : null;

  if (checked?.kind === 'refused') {
    return checked;
  }

  if (checked?.kind === 'unreadable') {
    return buildLiveRefusal(checked);
  }

  if (checked?.kind === 'locked') {
    return buildWriterRefusal(request.dataPath, checked);
  }

  const lock = steps.openLock(request.dataPath);

  if (lock.kind !== 'held') {
    return buildWriterRefusal(request.dataPath, lock);
  }

  try {
    if (lock.realPath !== destination) {
      return {
        kind: 'refused',
        reason: 'store-changed',
        detail:
          'The destination changed while the restore took the lock. Check the data path and try again',
      };
    }

    return await writeRestoredStore({
      request,
      steps,
      progress,
      lock,
      files,
      destination: checked,
    });
  } finally {
    lock.release();
  }
}

// A missing folder is fine: the restore makes it.
function probeIsNotFolder(path: string): boolean {
  return existsSync(path) && !statSync(path).isDirectory();
}

function buildWriterRefusal(
  path: string,
  lock: Exclude<WriterLock, { kind: 'held' }>,
): RefusedRestore {
  const detail =
    lock.kind === 'locked'
      ? `nixie runs on ${path}, or a backup or another restore holds it; stop nixie first`
      : `${path}: ${lock.reason}; nothing was changed. Put that right, such as by making room on a full disk or letting this user write to the store's folder, then run the restore again`;

  return { kind: 'refused', reason: `store-${lock.kind}`, detail };
}
