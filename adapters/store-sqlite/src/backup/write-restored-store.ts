import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { KEY_TABLES } from '@heynixie/events';
import { match } from 'ts-pattern';
import type { restoreStoreCopy } from '../restore-store-copy.ts';
import { COPY_FILES } from '../write-store-copy.ts';
import { checkLiveStore } from './check-live-store.ts';
import { RESTORE_KEYS_SUFFIX, RESTORING_SUFFIX } from './constants.ts';
import { isSystemError } from './is-system-error.ts';
import { readBackupDamage } from './read-backup-damage.ts';
import type { BackupRestoreRequest, RestoreWork, RestoredBackup } from './types.ts';

// Under the writer lock, so no start or backup meets a store part way through. A cut restore leaves
// the old store or the restored one, whole, and a rerun clears what it left.
export async function writeRestoredStore(work: RestoreWork): Promise<RestoredBackup> {
  const request = work.request;
  const files = work.files;
  const storePath = work.lock.realPath;
  const keysFolder = `${storePath}${RESTORE_KEYS_SUFFIX}`;
  const restoring = `${storePath}${RESTORING_SUFFIX}`;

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

  for (const path of [keysFolder, `${keysFolder}.partial`, restoring]) {
    rmSync(path, { recursive: true, force: true });
  }

  try {
    return await writeJoinedStore(work, restoring);
  } catch (error) {
    // On a full disk, what is left of the join would keep the room that a rerun needs.
    removeLeftJoin(restoring);
    throw error;
  } finally {
    if (files.backupKeys === null) {
      rmSync(keysFolder, { recursive: true, force: true });
      rmSync(`${keysFolder}.partial`, { recursive: true, force: true });
    }
  }
}

async function writeJoinedStore(work: RestoreWork, restoring: string): Promise<RestoredBackup> {
  const request = work.request;
  const steps = work.steps;
  const files = work.files;
  const storePath = work.lock.realPath;
  const putsBack = files.hasLive ? await checkLiveStore(work) : false;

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
    apartPath: files.backupKeys ?? join(`${storePath}${RESTORE_KEYS_SUFFIX}`, COPY_FILES.apart),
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

  // Before the swap, which puts the store on a new line: a kill after it would leave a store whose
  // files a rerun refuses to bring. Adding first only adds, so a rerun is safe.
  if (files.filesCopy !== null) {
    await steps.writeMissingFiles(files.filesCopy.from, files.filesCopy.to);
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
