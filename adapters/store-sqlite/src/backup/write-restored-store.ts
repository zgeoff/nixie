import { Database } from 'bun:sqlite';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { KEY_TABLES } from '@heynixie/events';
import { COPY_MARK_TABLE } from '@heynixie/storage';
import { match } from 'ts-pattern';
import { countMissingInFolder } from '../files-folder/count-missing-in-folder.ts';
import type { restoreStoreCopy } from '../restore-store-copy.ts';
import { COPY_FILES } from '../write-store-copy.ts';
import { checkLiveStore } from './check-live-store.ts';
import { RESTORE_STAGE_MARK, RESTORE_STAGE_PREFIX, UPGRADE_COPY_COLUMN } from './constants.ts';
import { formatStoreState } from './format-store-state.ts';
import { readBackupDamage } from './read-backup-damage.ts';
import { readCopiedNames } from './read-copied-names.ts';
import { removeRestoreLeftovers } from './remove-restore-leftovers.ts';
import type { BackupRestoreRequest, RefusedRestore, RestoreWork, RestoredBackup } from './types.ts';

// Under the writer lock, so no start or backup meets a store part way through. A cut restore leaves
// the old store or the restored one, whole, and a rerun clears what it left.
export async function writeRestoredStore(work: RestoreWork): Promise<RestoredBackup> {
  const request = work.request;
  const files = work.files;
  const storePath = work.lock.realPath;

  // Another restore may put a store in place or move it while this one waits for the lock, and
  // then the warning the user confirmed describes the wrong store.
  if (existsSync(request.dataPath) !== files.hasLive) {
    const change = files.hasLive
      ? `the store at ${request.dataPath} is gone`
      : `a store appeared at ${request.dataPath}`;

    return {
      kind: 'refused',
      reason: 'store-changed',
      detail: `${change} since the restore warned you; run the restore again to see what it does now`,
    };
  }

  // A damaged file can still join, and the store it makes doesn't start.
  const damaged = await readBackupDamage(files, request.dataPath);

  if (damaged !== null) {
    return damaged;
  }

  removeRestoreLeftovers(storePath);

  const staging = mkdtempSync(`${storePath}${RESTORE_STAGE_PREFIX}`);

  try {
    writeFileSync(join(staging, RESTORE_STAGE_MARK), '', { flag: 'wx' });

    return await writeJoinedStore(work, staging);
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

async function writeJoinedStore(work: RestoreWork, staging: string): Promise<RestoredBackup> {
  const request = work.request;
  const steps = work.steps;
  const files = work.files;
  const storePath = work.lock.realPath;
  const restoring = join(staging, COPY_FILES.data);
  const keysFolder = join(staging, 'keys');
  const putsBack = files.hasLive ? await checkLiveStore(work, keysFolder) : false;

  if (typeof putsBack !== 'boolean') {
    return putsBack;
  }

  // The last close removes the log, so a log left now belongs to another connection, and may
  // hold writes the store file lacks. The swap removes it, which would lose those writes.
  if (files.hasLive && existsSync(`${storePath}-wal`)) {
    return {
      kind: 'refused',
      reason: 'store-open',
      detail: `another process has ${request.dataPath} open; close it, then run the restore again`,
    };
  }

  const joined = await steps.restoreCopy({
    dataPath: files.backupData,
    apartPath: files.backupKeys ?? join(keysFolder, COPY_FILES.apart),
    apart: KEY_TABLES,
    storePath: restoring,
    lineID: request.ids.uuid(),
    putsBack,
  });

  if (joined.kind === 'refused') {
    return {
      kind: 'refused',
      reason: joined.reason,
      detail: formatJoinRefusal(request, joined),
    };
  }

  const isHeld = joined.isCopy;

  const filesRefusal = await writeRestoredFiles(work, restoring);

  if (filesRefusal !== null) {
    return filesRefusal;
  }

  // SQLite would replay the old store's log into the restored file.
  rmSync(`${storePath}-wal`, { force: true });
  rmSync(`${storePath}-shm`, { force: true });

  steps.moveStore(restoring, storePath);

  const restored: RestoredBackup = { kind: 'restored', isHeld };

  work.progress.restored = restored;

  // The mark names a copy of the old store and that store's line of history, so it stays in force
  // for the old store until the swap. The restored store is on a new line, and its first upgrade
  // ignores a mark that a kill here leaves.
  rmSync(`${request.dataPath}.upgrading`, { force: true });

  return restored;
}

type RestoreRefusal = Extract<Awaited<ReturnType<typeof restoreStoreCopy>>, { kind: 'refused' }>;

function formatJoinRefusal(request: BackupRestoreRequest, joined: RestoreRefusal): string {
  return match(joined.reason)
    .with(
      'no-mark',
      () =>
        `The data and keys don't have matching backup IDs. Use both files from the same backup. The store at ${request.dataPath} stays as it was`,
    )
    .with(
      'apart-older',
      'apart-other-line',
      () =>
        `the backup's data and keys do not belong together. The store at ${request.dataPath} stays as it was. Restore a complete backup`,
    )
    .with(
      'apart-incomplete',
      () =>
        `the backup's ${COPY_FILES.apart} doesn't hold as many keys as the backup recorded, so part of what it saved could never be read. The store at ${request.dataPath} stays as it was. Restore another backup`,
    )
    .with(
      'store-exists',
      () =>
        `a file appeared in the restore staging folder for ${request.dataPath}; run the restore again`,
    )
    .exhaustive();
}

async function writeRestoredFiles(
  work: RestoreWork,
  restoring: string,
): Promise<RefusedRestore | null> {
  const files = work.files;
  const request = work.request;

  // Local upgrade copies omit the bytes, including those the user may have forgotten since.
  if (
    files.filesCopy === null &&
    files.isLocalUpgradePath &&
    (files.backupKeys === null || probeUpgradeKeys(files.backupKeys))
  ) {
    return null;
  }

  const listKept = request.listKeptFiles;
  const kept = listKept === undefined ? [] : await readCopiedNames(restoring, listKept);

  // Add the files before the database changes line. A restore cut short can then add them again.
  const counted =
    files.filesCopy === null
      ? await countMissingInFolder({
          filesDir: request.filesDir,
          listKept: () => Promise.resolve(kept),
        })
      : await work.steps.writeMissingFiles(files.filesCopy.from, files.filesCopy.to, kept);

  return counted.missing === 0
    ? null
    : {
        kind: 'refused',
        reason: 'files-missing',
        detail: `the restore from ${files.from} would lack ${String(counted.missing)} of the ${String(counted.kept)} files that nixie keeps, and ${formatStoreState(request.dataPath, files.hasLive)}. Use a complete backup or put the missing files back in NIXIE_FILES_DIR`,
      };
}

function probeUpgradeKeys(keysPath: string): boolean {
  const keys = new Database(keysPath, { readonly: true });

  try {
    return (
      keys
        .query('select 1 from pragma_table_info(?) where name = ?')
        .get(COPY_MARK_TABLE, UPGRADE_COPY_COLUMN) !== null
    );
  } finally {
    keys.close();
  }
}
