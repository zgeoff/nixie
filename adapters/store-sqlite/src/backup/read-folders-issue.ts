import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { isInside } from './is-inside.ts';

interface NamedFolder {
  // What a refusal calls the folder, such as the setting that names it.
  readonly name: string;
  readonly path: string;
}

export interface GuardedFolders {
  // Each folder that a backup carries off this machine, or null when it isn't set.
  readonly filesDir: string | null;
  readonly backupDir: string | null;
  readonly dataPath: string;
  readonly rootKeyPath: string | null;

  // The folder of the copies of model requests, which no backup may hold, or null when it isn't set.
  readonly requestCopiesDir: string | null;

  // More folders whose files go into those.
  readonly sources: readonly NamedFolder[];
}

export interface FoldersIssue {
  readonly reason: string;
  readonly detail: string;
}

// Why the files folder and the backup folder can't be used as they are set, or null. A backup must
// carry off no set, no root key and no live store with its keys, and a restore, which clears the
// backup folder, must remove nothing else.
export function readFoldersIssue(guarded: GuardedFolders): FoldersIssue | null {
  const filesDir = guarded.filesDir;
  const backupDir = guarded.backupDir;
  const rootKeyPath = guarded.rootKeyPath;

  if (filesDir !== null && backupDir !== null && probeOverlaps(filesDir, backupDir)) {
    return {
      reason: 'folders-overlap',
      detail: `NIXIE_FILES_DIR names ${filesDir} and NIXIE_BACKUP_DIR names ${backupDir}, and one is inside the other; give each a folder of its own`,
    };
  }

  const copiesDir = guarded.requestCopiesDir;

  const backedUp = [
    { name: 'NIXIE_FILES_DIR', path: filesDir },
    { name: 'NIXIE_BACKUP_DIR', path: backupDir },
  ].find(
    (folder) =>
      copiesDir !== null &&
      folder.path !== null &&
      isInside(resolveRealPath(copiesDir), resolveRealPath(folder.path)),
  );

  if (backedUp !== undefined) {
    return {
      reason: 'request-copies-dir',
      detail: `NIXIE_REQUEST_COPIES_DIR is in the folder that ${backedUp.name} names, so a backup would hold the copies; give it a folder outside that one`,
    };
  }

  if (
    backupDir !== null &&
    isInside(resolveRealPath(guarded.dataPath), resolveRealPath(backupDir))
  ) {
    return {
      reason: 'store-in-backup-folder',
      detail: `NIXIE_BACKUP_DIR names ${backupDir}, which holds the store at ${guarded.dataPath}, and nixie removes old sets from that folder; give the sets a folder of their own`,
    };
  }

  if (filesDir !== null && isInside(resolveRealPath(guarded.dataPath), resolveRealPath(filesDir))) {
    return {
      reason: 'store-in-files-folder',
      detail: `NIXIE_FILES_DIR names ${filesDir}, which holds the store at ${guarded.dataPath}, and a backup would carry the store's keys off beside the data they open; give the files a folder of their own`,
    };
  }

  const folders = [
    ...(filesDir === null ? [] : [{ name: 'NIXIE_FILES_DIR', path: filesDir }]),
    ...(backupDir === null ? [] : [{ name: 'NIXIE_BACKUP_DIR', path: backupDir }]),
    ...guarded.sources,
  ];

  if (folders.length === 0) {
    return null;
  }

  if (rootKeyPath === null) {
    return {
      reason: 'no-root-key-path',
      detail:
        "NIXIE_ROOT_KEY_PATH is unset, so nixie can't tell the root key from the files it keeps and backs up; set it to the root key file nixie start reads, then try again",
    };
  }

  if (statSync(rootKeyPath, { throwIfNoEntry: false })?.isFile() !== true) {
    return {
      reason: 'no-root-key',
      detail: `NIXIE_ROOT_KEY_PATH names ${rootKeyPath}, where no file is, so nixie can't tell the root key from the files it keeps and backs up; put the root key file there, then try again`,
    };
  }

  const holding = folders.find((folder) => probeHoldsFile(folder.path, rootKeyPath));

  return holding === undefined
    ? null
    : {
        reason: 'root-key-in-folder',
        detail: `${holding.name} is ${holding.path}, which holds the root key file or a hard link to it, and a backup would carry the key off with the data it opens; move the root key out of that folder, then try again`,
      };
}

function probeOverlaps(left: string, right: string): boolean {
  const real = [resolveRealPath(left), resolveRealPath(right)] as const;

  return isInside(real[0], real[1]) || isInside(real[1], real[0]);
}

// The path with every symlink resolved, through the nearest folder that exists.
function resolveRealPath(path: string): string {
  const whole = resolve(path);

  return existsSync(whole)
    ? realpathSync(whole)
    : join(resolveRealPath(dirname(whole)), basename(whole));
}

function probeHoldsFile(folder: string, filePath: string): boolean {
  if (!existsSync(folder)) {
    return false;
  }

  if (isInside(realpathSync(filePath), realpathSync(folder))) {
    return true;
  }

  const file = statSync(filePath, { bigint: true });

  // A file with one name has no other in the folder, which may hold many files.
  if (file.nlink === 1n) {
    return false;
  }

  return readdirSync(folder, { recursive: true, withFileTypes: true }).some((entry) => {
    const found = entry.isFile()
      ? statSync(join(entry.parentPath, entry.name), { bigint: true, throwIfNoEntry: false })
      : undefined;

    return found?.dev === file.dev && found.ino === file.ino;
  });
}
