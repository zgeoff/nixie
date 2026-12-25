import { existsSync, realpathSync, renameSync, rmSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { SHARED_FILES } from '@heynixie/backup-set';
import { KEY_TABLES, LOG_SEQ } from '@heynixie/events';
import type { Clock, IDSource, Log } from '@heynixie/kernel';
import { withFileLock } from '@zgeoff/std/with-file-lock';
import { match } from 'ts-pattern';
import { createFolderFlushed } from '../files-folder/create-folder-flushed.ts';
import { writeFolderFlushed } from '../files-folder/write-folder-flushed.ts';
import { openSqliteStore } from '../open-sqlite-store.ts';
import { openWriterLock } from '../open-writer-lock.ts';
import type { HeldWriterLock } from '../open-writer-lock.ts';
import { restoreStoreCopy } from '../restore-store-copy.ts';
import { DatabaseError } from '../sqlite/database-error.ts';
import { isDamageError } from '../sqlite/is-damage-error.ts';
import { isLockError } from '../sqlite/is-lock-error.ts';
import { COPY_FILES, writeStoreCopy } from '../write-store-copy.ts';
import { BACKUP_FILES_FOLDER, RESTORE_KEYS_SUFFIX, RESTORING_SUFFIX } from './constants.ts';
import { formatShellWord } from './format-shell-word.ts';
import { isInside } from './is-inside.ts';
import { readFileDamage } from './read-file-damage.ts';
import { readFoldersIssue } from './read-folders-issue.ts';
import { readMarkedCopy } from './read-marked-copy.ts';
import { readStagedSets } from './read-staged-sets.ts';
import { removeStagedSets } from './remove-staged-sets.ts';
import { writeMissingFiles } from './write-missing-files.ts';

export interface BackupRestoreRequest {
  // The backup's folder, which may be relative to where the caller runs.
  readonly from: string;
  readonly dataPath: string;

  // The folder the files' bytes live in, or null when they live in the store.
  readonly filesDir: string | null;

  // The folder nixie shares with the backup job, or null when no backups are staged.
  readonly backupDir: string | null;

  // The root key file that start reads, which neither folder may hold.
  readonly rootKeyPath: string | null;
  readonly isConfirmed: boolean;

  // Takes each line about what the restore loses, brings back or adds, before anything changes.
  readonly warn: (line: string) => void;
  readonly log: Log;
  readonly clock: Clock;
  readonly ids: IDSource;
}

// The steps that touch the disk, in the order a restore takes them.
export interface RestoreSteps {
  readonly openLock: typeof openWriterLock;

  // Opens the store at the data path, to copy its keys.
  readonly openStore: typeof openSqliteStore;
  readonly writeCopy: typeof writeStoreCopy;
  readonly restoreCopy: typeof restoreStoreCopy;

  // Adds the backup's files that the files' folder lacks, before the swap.
  readonly writeMissingFiles: typeof writeMissingFiles;

  // Clears the sets that the replaced store staged, before the swap.
  readonly removeSets: typeof removeStagedSets;

  // Renames the restored store over the one at the data path, in one step.
  readonly moveStore: (from: string, to: string) => void;
}

export const RESTORE_STEPS: RestoreSteps = {
  openLock: openWriterLock,
  openStore: openSqliteStore,
  writeCopy: writeStoreCopy,
  restoreCopy: restoreStoreCopy,
  writeMissingFiles,
  removeSets: removeStagedSets,
  moveStore: renameSync,
};

export type RestoredBackup =
  | {
      readonly kind: 'restored';

      // Work may have run since the backup, so nixie starts held.
      readonly isHeld: boolean;
    }
  | { readonly kind: 'refused'; readonly reason: string; readonly detail: string };

// Restores a backup with nixie stopped, with the newest keys there are: a fresh copy of the store
// at the data path, or the backup's own when there is none. Unconfirmed, it warns of what the restore
// would lose or bring back, and changes nothing.
export async function restoreBackup(
  request: BackupRestoreRequest,
  steps: RestoreSteps = RESTORE_STEPS,
): Promise<RestoredBackup> {
  const from = resolve(request.from);
  const backupData = join(from, COPY_FILES.data);
  const backupKeys = join(from, COPY_FILES.apart);
  const hasLive = existsSync(request.dataPath);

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

  if (!hasLive && !existsSync(backupKeys)) {
    return {
      kind: 'refused',
      reason: 'no-keys',
      detail: `${from} holds no ${COPY_FILES.apart}, and no store at ${request.dataPath} gives newer keys; name a folder that nixie backup wrote`,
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

  const warning = hasLive
    ? `warning: the restore replaces the store at ${request.dataPath} with the backup in ${from}, and what nixie wrote since the backup is lost; what you forgot since the backup stays forgotten, because the restore keeps the store's newer keys`
    : `warning: there is no store at ${request.dataPath}, so the restore uses the keys in the backup, and anything you forgot after the backup comes back`;

  request.warn(warning);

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
        : `${request.dataPath}: ${lock.reason}`;

    return { kind: 'refused', reason: `store-${lock.kind}`, detail };
  }

  try {
    const write = () =>
      writeRestoredStore(request, steps, lock, {
        from,
        backupData,
        backupKeys,
        hasLive,
        filesCopy,
      });

    return await (backupDir === null ? write() : writeUnderJobLock(backupDir, write));
  } finally {
    lock.release();
  }
}

// A missing folder is fine: the restore makes it.
function probeIsNotFolder(path: string): boolean {
  return existsSync(path) && !statSync(path).isDirectory();
}

interface BackupFiles {
  readonly from: string;
  readonly backupData: string;
  readonly backupKeys: string;
  readonly hasLive: boolean;

  // The backup's files and the folder they go into, or null when the backup holds none.
  readonly filesCopy: { readonly from: string; readonly to: string } | null;
}

interface LiveKeys {
  readonly kind: 'written';
  readonly path: string;

  // The restore puts back the copy that an upgrade of this store took, which hasn't started well.
  readonly putsBack: boolean;
}

type Refused = Extract<RestoredBackup, { kind: 'refused' }>;

// Under the writer lock, so no start or backup meets a store part way through. A cut restore leaves
// the old store or the restored one, whole, and a rerun clears what it left.
async function writeRestoredStore(
  request: BackupRestoreRequest,
  steps: RestoreSteps,
  lock: HeldWriterLock,
  files: BackupFiles,
): Promise<RestoredBackup> {
  const storePath = lock.realPath;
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
  const damaged = await readBackupDamage(request, files);

  if (damaged !== null) {
    return damaged;
  }

  for (const path of [keysFolder, `${keysFolder}.partial`, restoring]) {
    rmSync(path, { recursive: true, force: true });
  }

  let isHeld: boolean;

  // The fresh copy holds the newest keys, so it goes before the swap: a forget after the restore
  // reaches every key that remains.
  try {
    const keys: LiveKeys | Refused = files.hasLive
      ? await writeLiveKeys(request, steps, lock, { keysFolder, from: files.from })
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
      return { kind: 'refused', reason: joined.reason, detail: formatJoinRefusal(request, joined) };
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
    await steps.removeSets(request.backupDir);
  }

  // SQLite would replay the old store's log into the restored file.
  rmSync(`${storePath}-wal`, { force: true });
  rmSync(`${storePath}-shm`, { force: true });

  steps.moveStore(restoring, storePath);

  // The mark names a copy of the old store and that store's line of history, so it stays in force
  // for the old store until the swap. The restored store is on a new line, and its first upgrade
  // ignores a mark that a kill here leaves.
  rmSync(`${request.dataPath}.upgrading`, { force: true });

  return { kind: 'restored', isHeld };
}

// A copy that an upgrade took holds no keys, so a missing keys file is no damage.
async function readBackupDamage(
  request: BackupRestoreRequest,
  files: BackupFiles,
): Promise<Refused | null> {
  const paths = [files.backupData, files.backupKeys].filter((path) => existsSync(path));

  for (const path of paths) {
    const damage = await readFileDamage(path);

    if (damage !== null) {
      const state = files.hasLive
        ? `the store at ${request.dataPath} stays as it was`
        : `there is still no store at ${request.dataPath}`;

      return {
        kind: 'refused',
        reason: 'backup-damaged',
        detail: `the ${basename(path)} in ${files.from} is damaged: ${damage}; nothing was restored, and ${state}. Restore another backup`,
      };
    }
  }

  return null;
}

interface KeysFolders {
  readonly keysFolder: string;

  // The folder that the restore reads.
  readonly from: string;
}

// Copies the store at the data path, under the lock the restore holds, and returns the path of its
// keys.
async function writeLiveKeys(
  request: BackupRestoreRequest,
  steps: RestoreSteps,
  lock: HeldWriterLock,
  folders: KeysFolders,
): Promise<LiveKeys | Refused> {
  const opened = await steps.openStore(request.dataPath, {
    writerLock: lock,
    log: request.log,
  });

  if (opened.kind !== 'opened') {
    return match(opened)
      .with({ kind: 'locked' }, () => buildLockRefusal(request.dataPath))
      .with({ kind: 'hard-linked' }, () => ({
        kind: 'refused' as const,
        reason: 'store-hard-linked',
        detail: `${request.dataPath} has a second hard link`,
      }))
      .with({ kind: 'unreadable', isDamaged: true }, (damaged) =>
        buildDamageRefusal(request.dataPath, damaged.reason),
      )
      .with({ kind: 'unreadable' }, (unreadable) => ({
        kind: 'refused' as const,
        reason: 'store-unreadable',
        detail: `${request.dataPath}: ${unreadable.reason}; check that this user can read the store, then try again`,
      }))
      .exhaustive();
  }

  try {
    await steps.writeCopy(opened.store, {
      folder: folders.keysFolder,
      copyID: request.ids.uuid(),
      takenAtMs: request.clock.now(),
      apart: KEY_TABLES,
      seqFrom: LOG_SEQ,
      lineID: request.ids.uuid(),
    });

    const lineID = await opened.store.readLineID();
    const marked = await readMarkedCopy(request.dataPath, lineID);

    return {
      kind: 'written',
      path: join(folders.keysFolder, COPY_FILES.apart),
      putsBack: marked !== null && realpathSync(marked.folder) === realpathSync(folders.from),
    };
  } catch (error) {
    // Another program may lock only the writes, which still lets the store open.
    if (isLockError(error)) {
      return buildLockRefusal(request.dataPath);
    }

    // The open reads only the start of the file, and the copy reads every page.
    if (error instanceof DatabaseError && isDamageError(error)) {
      return buildDamageRefusal(request.dataPath, error.message);
    }

    throw error;
  } finally {
    await opened.store.close();
  }
}

// The restore holds nixie's writer lock, so only another program can lock the store's own file.
function buildLockRefusal(dataPath: string): Refused {
  return {
    kind: 'refused',
    reason: 'store-locked',
    detail: `${dataPath} is locked by another program, such as a database tool; try again once it has ended`,
  };
}

function buildDamageRefusal(dataPath: string, reason: string): Refused {
  return {
    kind: 'refused',
    reason: 'store-unreadable',
    detail: `${dataPath}: ${reason}; move it aside to restore with the backup's own keys, and anything you forgot after the backup comes back`,
  };
}

type RestoreRefusal = Extract<Awaited<ReturnType<typeof restoreStoreCopy>>, { kind: 'refused' }>;

function formatJoinRefusal(request: BackupRestoreRequest, joined: RestoreRefusal): string {
  return match(joined.reason)
    .with(
      'no-mark',
      () =>
        `the backup or the store's keys carry no copy mark; name a folder that nixie backup wrote. The store at ${request.dataPath} stays as it was`,
    )
    .with(
      'apart-older',
      () =>
        `the store at ${request.dataPath} holds keys older than the backup's data, which would bring back what was forgotten; it stays as it was. Restore an older backup, or move the store aside first to restore this one with its own keys, and anything you forgot after the backup comes back`,
    )
    .with(
      'apart-other-line',
      () =>
        `the backup comes from another line of history than the store at ${request.dataPath}, such as another installation or a store restored since; it stays as it was. To restore the backup with its own keys, move the store aside first, and anything you forgot after the backup comes back`,
    )
    .with(
      'store-exists',
      () => `${request.dataPath}${RESTORING_SUFFIX} exists; run the restore again`,
    )
    .exhaustive();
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
