import { existsSync, realpathSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { KEY_TABLES, LOG_SEQ } from '@heynixie/events';
import type { Clock, IDSource } from '@heynixie/kernel';
import type {
  COPY_FILES,
  HeldWriterLock,
  openSqliteStore,
  openWriterLock,
  restoreStoreCopy,
  writeStoreCopy,
} from '@heynixie/store-sqlite';
import { match } from 'ts-pattern';
import { BACKUP_FILES_FOLDER, RESTORE_KEYS_SUFFIX, RESTORING_SUFFIX } from './constants.ts';
import { formatShellWord } from './format-shell-word.ts';
import { readMarkedCopy } from './read-marked-copy.ts';
import type { writeMissingFiles } from './write-missing-files.ts';

export interface RestoreCommand {
  // The backup's folder as the operator named it, which may be relative to where the command runs.
  readonly from: string;
  readonly dataPath: string;

  // The folder the files' bytes live in, or null when they live in the store.
  readonly filesDir: string | null;
  readonly isConfirmed: boolean;
  readonly print: (line: string) => void;
  readonly clock: Clock;
  readonly ids: IDSource;

  // The adapter's lock, open, copy and restore, and the names of a copy's files, which the command
  // passes in.
  readonly openLock: typeof openWriterLock;
  readonly openStore: typeof openSqliteStore;
  readonly writeCopy: typeof writeStoreCopy;
  readonly restoreCopy: typeof restoreStoreCopy;
  readonly copyFiles: typeof COPY_FILES;

  // Adds the backup's files that the files' folder lacks, before the swap.
  readonly writeMissingFiles: typeof writeMissingFiles;

  // Renames the restored store over the one at the data path, in one step.
  readonly moveStore: (from: string, to: string) => void;
}

type Restored =
  | {
      readonly kind: 'restored';

      // Work may have run since the backup, so nixie starts held.
      readonly isHeld: boolean;
    }
  | { readonly kind: 'refused'; readonly reason: string; readonly detail: string };

// Restores a backup with nixie stopped, with the newest keys there are: a fresh copy of the store
// at the data path, or the backup's own when there is none. Unconfirmed, it says what the restore
// would lose or bring back, and changes nothing. Returns the exit code.
export async function runRestore(command: RestoreCommand): Promise<number> {
  const from = resolve(command.from);
  const backupData = join(from, command.copyFiles.data);
  const backupKeys = join(from, command.copyFiles.apart);
  const hasLive = existsSync(command.dataPath);

  // A symlink may name a .partial folder by another name.
  if (
    from.endsWith('.partial') ||
    !existsSync(backupData) ||
    realpathSync(from).endsWith('.partial')
  ) {
    command.print(
      `refused no-backup: ${from} holds no whole backup; name the folder that nixie backup wrote`,
    );

    return 1;
  }

  if (!hasLive && !existsSync(backupKeys)) {
    command.print(
      `refused no-keys: ${from} holds no ${command.copyFiles.apart}, and no store at ${command.dataPath} gives newer keys; name a folder that nixie backup wrote`,
    );

    return 1;
  }

  const backupFiles = join(from, BACKUP_FILES_FOLDER);
  const hasFiles = existsSync(backupFiles);

  if (hasFiles && command.filesDir === null) {
    command.print(
      `refused no-files-dir: ${from} holds files, and NIXIE_FILES_DIR is unset; set NIXIE_FILES_DIR to the folder nixie start keeps its files in, then run the restore again`,
    );

    return 1;
  }

  if (hasFiles && command.filesDir !== null && probeIsNotFolder(command.filesDir)) {
    command.print(
      `refused files-dir-not-folder: NIXIE_FILES_DIR names ${command.filesDir}, which is not a folder; set NIXIE_FILES_DIR to the folder nixie start keeps its files in, then run the restore again`,
    );

    return 1;
  }

  const filesCopy =
    hasFiles && command.filesDir !== null ? { from: backupFiles, to: command.filesDir } : null;

  const warning = hasLive
    ? `warning: the restore replaces the store at ${command.dataPath} with the backup in ${from}, and what nixie wrote since the backup is lost; what you forgot since the backup stays forgotten, because the restore keeps the store's newer keys`
    : `warning: there is no store at ${command.dataPath}, so the restore uses the keys in the backup, and anything you forgot after the backup comes back`;

  command.print(warning);

  if (filesCopy !== null) {
    command.print(
      `the restore adds each file in ${filesCopy.from} that ${filesCopy.to} lacks, and replaces or removes none there`,
    );
  }

  if (!command.isConfirmed) {
    command.print(
      `refused unconfirmed: to restore, run nixie restore --from ${formatShellWord(from)} --yes`,
    );

    return 2;
  }

  const lock = command.openLock(command.dataPath);

  if (lock.kind !== 'held') {
    const detail =
      lock.kind === 'locked'
        ? `nixie runs on ${command.dataPath}, or a backup or another restore holds it; stop nixie first`
        : `${command.dataPath}: ${lock.reason}`;

    command.print(`refused store-${lock.kind}: ${detail}`);

    return 1;
  }

  let restored: Restored;

  try {
    restored = await writeRestoredStore(command, lock, {
      from,
      backupData,
      backupKeys,
      hasLive,
      filesCopy,
    });
  } finally {
    lock.release();
  }

  if (restored.kind === 'refused') {
    command.print(`refused ${restored.reason}: ${restored.detail}`);

    return 1;
  }

  const next = restored.isHeld
    ? 'nixie starts held, and runs its work again once you resume it'
    : 'the store is as it was before the upgrade, with no new hold';

  command.print(`restored ${command.dataPath} from ${from}; ${next}`);

  return 0;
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

type Refused = Extract<Restored, { kind: 'refused' }>;

interface LiveKeys {
  readonly kind: 'written';
  readonly path: string;

  // The restore puts back the copy that an upgrade of this store took, which hasn't started well.
  readonly putsBack: boolean;
}

// Under the writer lock, so no start or backup meets a store part way through. A cut restore leaves
// the old store or the restored one, whole, and a rerun clears what it left.
async function writeRestoredStore(
  command: RestoreCommand,
  lock: HeldWriterLock,
  files: BackupFiles,
): Promise<Restored> {
  const storePath = lock.realPath;
  const keysFolder = `${storePath}${RESTORE_KEYS_SUFFIX}`;
  const restoring = `${storePath}${RESTORING_SUFFIX}`;

  // Another restore may put a store in place or move it while this one waits for the lock, and
  // then the warning the user confirmed names the wrong keys.
  if (existsSync(command.dataPath) !== files.hasLive) {
    const change = files.hasLive
      ? `the store at ${command.dataPath} is gone`
      : `a store appeared at ${command.dataPath}`;

    return {
      kind: 'refused',
      reason: 'store-changed',
      detail: `${change} since the restore warned you; run the restore again to see what it does now`,
    };
  }

  for (const path of [keysFolder, `${keysFolder}.partial`, restoring]) {
    rmSync(path, { recursive: true, force: true });
  }

  let isHeld: boolean;

  // The fresh copy holds the newest keys, so it goes before the swap: a forget after the restore
  // reaches every key that remains.
  try {
    const keys: LiveKeys | Refused = files.hasLive
      ? await writeLiveKeys(command, lock, { keysFolder, from: files.from })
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
        detail: `another process has ${command.dataPath} open; close it, then run the restore again`,
      };
    }

    const joined = await command.restoreCopy({
      dataPath: files.backupData,
      apartPath: keys.path,
      apart: KEY_TABLES,
      storePath: restoring,
      lineID: command.ids.uuid(),
      putsBack: keys.putsBack,
    });

    if (joined.kind === 'refused') {
      return { kind: 'refused', reason: joined.reason, detail: formatJoinRefusal(command, joined) };
    }

    isHeld = joined.isCopy;
  } finally {
    rmSync(keysFolder, { recursive: true, force: true });
    rmSync(`${keysFolder}.partial`, { recursive: true, force: true });
  }

  // Before the swap, which puts the store on a new line: a kill after it would leave a store whose
  // files a rerun refuses to bring. Adding first only adds, so a rerun is safe.
  if (files.filesCopy !== null) {
    await command.writeMissingFiles(files.filesCopy.from, files.filesCopy.to);
  }

  // SQLite would replay the old store's log into the restored file.
  rmSync(`${storePath}-wal`, { force: true });
  rmSync(`${storePath}-shm`, { force: true });

  command.moveStore(restoring, storePath);

  // The mark names a copy of the old store and that store's line of history, so it stays in force
  // for the old store until the swap. The restored store is on a new line, and its first upgrade
  // ignores a mark that a kill here leaves.
  rmSync(`${command.dataPath}.upgrading`, { force: true });

  return { kind: 'restored', isHeld };
}

interface KeysFolders {
  readonly keysFolder: string;

  // The folder that the restore reads.
  readonly from: string;
}

// Copies the store at the data path, under the lock the restore holds, and returns the path of its
// keys.
async function writeLiveKeys(
  command: RestoreCommand,
  lock: HeldWriterLock,
  folders: KeysFolders,
): Promise<LiveKeys | Refused> {
  const opened = await command.openStore(command.dataPath, {
    writerLock: lock,
    onCommitHookError: (error) => {
      command.print(`warning: a commit hook failed: ${String(error)}`);
    },
  });

  if (opened.kind !== 'opened') {
    const detail =
      opened.kind === 'unreadable'
        ? `${command.dataPath}: ${opened.reason}; move it aside to restore with the backup's own keys`
        : `${command.dataPath} has a second hard link`;

    return { kind: 'refused', reason: `store-${opened.kind}`, detail };
  }

  try {
    await command.writeCopy(opened.store, {
      folder: folders.keysFolder,
      copyID: command.ids.uuid(),
      takenAtMs: command.clock.now(),
      apart: KEY_TABLES,
      seqFrom: LOG_SEQ,
      lineID: command.ids.uuid(),
    });

    const lineID = await opened.store.readLineID();
    const marked = await readMarkedCopy(command.dataPath, lineID);

    return {
      kind: 'written',
      path: join(folders.keysFolder, command.copyFiles.apart),
      putsBack: marked !== null && realpathSync(marked.folder) === realpathSync(folders.from),
    };
  } finally {
    await opened.store.close();
  }
}

type RestoreRefusal = Extract<
  Awaited<ReturnType<RestoreCommand['restoreCopy']>>,
  { kind: 'refused' }
>;

function formatJoinRefusal(command: RestoreCommand, joined: RestoreRefusal): string {
  return match(joined.reason)
    .with(
      'no-mark',
      () =>
        `the backup or the store's keys carry no copy mark; name a folder that nixie backup wrote. The store at ${command.dataPath} stays as it was`,
    )
    .with(
      'apart-older',
      () =>
        `the store at ${command.dataPath} holds keys older than the backup's data, which would bring back what was forgotten; it stays as it was. Restore an older backup, or move the store aside first to restore this one with its own keys, and anything you forgot after the backup comes back`,
    )
    .with(
      'apart-other-line',
      () =>
        `the backup comes from another line of history than the store at ${command.dataPath}, such as another installation or a store restored since; it stays as it was. To restore the backup with its own keys, move the store aside first, and anything you forgot after the backup comes back`,
    )
    .with(
      'store-exists',
      () => `${command.dataPath}${RESTORING_SUFFIX} exists; run the restore again`,
    )
    .exhaustive();
}
