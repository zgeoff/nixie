import { existsSync, rmSync } from 'node:fs';
import { KEY_TABLES } from '@heynixie/events';
import { match } from 'ts-pattern';
import type { restoreStoreCopy } from '../restore-store-copy.ts';
import { RESTORE_KEYS_SUFFIX, RESTORING_SUFFIX } from './constants.ts';
import { isSystemError } from './is-system-error.ts';
import { readBackupDamage } from './read-backup-damage.ts';
import { readStoreFiles } from './read-store-files.ts';
import type { BackupRestoreRequest, RefusedRestore, RestoreWork, RestoredBackup } from './types.ts';
import { writeLiveKeys } from './write-live-keys.ts';
import type { LiveKeys } from './write-live-keys.ts';

// Under the writer lock, so no start or backup meets a store part way through. A cut restore leaves
// the old store or the restored one, whole, and a rerun clears what it left.
export async function writeRestoredStore(work: RestoreWork): Promise<RestoredBackup> {
  const request = work.request;
  const files = work.files;
  const storePath = work.lock.realPath;
  const keysFolder = `${storePath}${RESTORE_KEYS_SUFFIX}`;
  const restoring = `${storePath}${RESTORING_SUFFIX}`;

  // Another restore may put a store in place or move it while this one waits for the lock, and
  // then the warning the user confirmed names the wrong keys.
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

  for (const path of [keysFolder, `${keysFolder}.partial`, restoring]) {
    rmSync(path, { recursive: true, force: true });
  }

  try {
    return await writeJoinedStore(work, keysFolder, restoring);
  } catch (error) {
    // On a full disk, what is left of the join would keep the room that a rerun needs.
    removeLeftJoin(restoring);
    throw error;
  }
}

async function writeJoinedStore(
  work: RestoreWork,
  keysFolder: string,
  restoring: string,
): Promise<RestoredBackup> {
  const request = work.request;
  const steps = work.steps;
  const files = work.files;
  const storePath = work.lock.realPath;
  let isHeld: boolean;

  // The fresh copy holds the newest keys, so it goes before the swap: a forget after the restore
  // reaches every key that remains.
  try {
    const keys: LiveKeys | RefusedRestore = files.hasLive
      ? await writeLiveKeys(work, keysFolder)
      : { kind: 'written', path: files.backupKeys, putsBack: false };

    if (keys.kind === 'refused') {
      return keys;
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
      apartPath: keys.path,
      apart: KEY_TABLES,
      storePath: restoring,
      lineID: request.ids.uuid(),
      putsBack: keys.putsBack,
    });

    if (joined.kind === 'refused') {
      return {
        kind: 'refused',
        reason: joined.reason,
        detail: formatJoinRefusal(request, readStoreFiles(request.dataPath, storePath), joined),
      };
    }

    isHeld = joined.isCopy;
  } finally {
    rmSync(keysFolder, { recursive: true, force: true });
    rmSync(`${keysFolder}.partial`, { recursive: true, force: true });
  }

  // Before the swap, which puts the store on a new line: a kill after it would leave a store whose
  // files a rerun refuses to bring. Adding first only adds, so a rerun is safe.
  if (files.filesCopy !== null) {
    await steps.writeMissingFiles(files.filesCopy.from, files.filesCopy.to);
  }

  // The job would ship them as the newest backup, though they hold the store that goes.
  if (request.backupDir !== null) {
    work.progress.isClearingSets = true;

    await steps.removeSets(request.backupDir);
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

function formatJoinRefusal(
  request: BackupRestoreRequest,
  storeFiles: string,
  joined: RestoreRefusal,
): string {
  return match(joined.reason)
    .with(
      'no-mark',
      () =>
        `the backup or the store's keys carry no copy mark; name a folder that nixie backup wrote. The store at ${request.dataPath} stays as it was`,
    )
    .with(
      'apart-older',
      () =>
        `the store at ${request.dataPath} holds keys older than the backup's data, which would bring back what was forgotten; it stays as it was. Restore an older backup, or move the store aside first with ${storeFiles}, to restore this one with its own keys, and anything you forgot after the backup comes back`,
    )
    .with(
      'apart-other-line',
      () =>
        `the backup comes from another line of history than the store at ${request.dataPath}, such as another installation or a store restored since; it stays as it was. To restore the backup with its own keys, move the store aside first with ${storeFiles}, and anything you forgot after the backup comes back`,
    )
    .with(
      'store-exists',
      () => `${request.dataPath}${RESTORING_SUFFIX} exists; run the restore again`,
    )
    .exhaustive();
}

function removeLeftJoin(restoring: string): void {
  const partial = `${restoring}.partial`;

  for (const path of [restoring, partial, `${partial}-wal`, `${partial}-shm`]) {
    try {
      rmSync(path, { force: true });
    } catch (error) {
      // The next restore or good start removes it, and the failure that came first says more.
      if (!isSystemError(error)) {
        throw error;
      }
    }
  }
}
