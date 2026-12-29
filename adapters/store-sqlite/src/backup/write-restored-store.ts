import { existsSync, lstatSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { KEY_TABLES } from '@heynixie/events';
import { match } from 'ts-pattern';
import type { KeptFile, MissingFiles } from '../files-folder/count-missing-files.ts';
import { countMissingInFolder } from '../files-folder/count-missing-in-folder.ts';
import type { restoreStoreCopy } from '../restore-store-copy.ts';
import { COPY_FILES } from '../write-store-copy.ts';
import { checkLiveStore } from './check-live-store.ts';
import { RESTORE_STAGE_MARK, RESTORE_STAGE_PREFIX } from './constants.ts';
import { formatStageIdentity } from './format-stage-identity.ts';
import { formatStoreState } from './format-store-state.ts';
import { probeUpgradeCopy } from './probe-upgrade-copy.ts';
import { readBackupDamage } from './read-backup-damage.ts';
import { readCopiedFiles } from './read-copied-files.ts';
import { removeRestoreStages } from './remove-restore-stages.ts';
import type { BackupRestoreRequest, RefusedRestore, RestoreWork, RestoredBackup } from './types.ts';

// Under the writer lock, so no start or backup meets a store part way through. A cut restore leaves
// the old store or the restored one, whole.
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

  removeRestoreStages(storePath, [files.from, request.filesDir, request.rootKeyPath]);

  // A damaged file can still join, and the store it makes doesn't start.
  const damaged = await readBackupDamage(files, request.dataPath);

  if (damaged !== null) {
    return damaged;
  }

  const isUpgradeCopy = files.isLocalUpgradePath && probeUpgradeCopy(realpathSync(files.from));
  const listKept = request.listKeptFiles;

  const kept =
    isUpgradeCopy || listKept === undefined
      ? []
      : await readCopiedFiles(files.backupData, listKept);

  const counted = await countMissingInFolder({
    filesDir: files.filesCopy?.from ?? null,
    listKept: () => Promise.resolve(kept),
  });

  if (counted.missing > 0) {
    return buildFilesRefusal(work, counted);
  }

  const staging = mkdtempSync(`${storePath}${RESTORE_STAGE_PREFIX}`);

  try {
    const identity = formatStageIdentity(lstatSync(staging, { bigint: true }), staging);

    writeFileSync(join(staging, RESTORE_STAGE_MARK), identity, { flag: 'wx', flush: true });

    return await writeJoinedStore(work, staging, isUpgradeCopy, kept);
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

function buildFilesRefusal(work: RestoreWork, counted: MissingFiles): RefusedRestore {
  const files = work.files;
  const request = work.request;

  return {
    kind: 'refused',
    reason: 'files-missing',
    detail: `the restore from ${files.from} would lack ${String(counted.missing)} of the ${String(counted.kept)} files that nixie keeps, and ${formatStoreState(request.dataPath, files.hasLive)}. Use a complete backup that holds those files`,
  };
}

async function writeJoinedStore(
  work: RestoreWork,
  staging: string,
  isUpgradeCopy: boolean,
  kept: readonly KeptFile[],
): Promise<RestoredBackup> {
  const request = work.request;
  const steps = work.steps;
  const files = work.files;
  const storePath = work.lock.realPath;
  const restoring = join(staging, COPY_FILES.data);
  const putsBack = files.hasLive ? await checkLiveStore(work, isUpgradeCopy) : false;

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
    apartPath: files.backupKeys,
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

  if (files.filesCopy !== null) {
    const destination = files.filesCopy.to;

    const blocked = kept.find((file) => {
      const entry = lstatSync(join(destination, file.name), { throwIfNoEntry: false });

      return entry !== undefined && (!entry.isFile() || entry.size !== file.sealedBytes);
    });

    if (blocked !== undefined) {
      return {
        kind: 'refused',
        reason: 'files-missing',
        detail: `${join(destination, blocked.name)} does not hold the required file. Move the entry aside, then run the restore again`,
      };
    }

    const counted = await steps.writeMissingFiles(files.filesCopy, kept, staging);

    if (counted.missing > 0) {
      return buildFilesRefusal(work, counted);
    }

    const unavailable = kept.find((file) => {
      const entry = lstatSync(join(destination, file.name), { throwIfNoEntry: false });

      return entry?.isFile() !== true || entry.size !== file.sealedBytes;
    });

    if (unavailable !== undefined) {
      return {
        kind: 'refused',
        reason: 'files-missing',
        detail: `${join(destination, unavailable.name)} is unavailable or incomplete after copying. Check that path, then run the restore again`,
      };
    }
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
