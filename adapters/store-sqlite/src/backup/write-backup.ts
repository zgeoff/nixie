import { existsSync, realpathSync, renameSync, rmSync, statSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join } from 'node:path';
import type { BackupAnswer } from '@heynixie/contract/host';
import type { Clock, IDSource } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import invariant from 'tiny-invariant';
import { copyStore } from '../staging/copy-store.ts';
import { BACKUP_FILES_FOLDER } from './constants.ts';
import { isInside } from './is-inside.ts';
import { readCopiedNames } from './read-copied-names.ts';
import { readFileIdentity } from './read-file-identity.ts';
import { readStoreNames } from './read-store-names.ts';
import { resolveRealPath } from './resolve-real-path.ts';
import { writeFilesCopy } from './write-files-copy.ts';

export interface BackupRequest {
  // A new folder, by its absolute path.
  readonly folder: string;
  readonly dataPath: string;
  readonly clock: Clock;
  readonly ids: IDSource;

  // The folder the files' bytes live in, or null when they live in the store.
  readonly filesDir: string | null;

  // The folder that nixie shares with the backup job, or null when it isn't set.
  readonly backupDir: string | null;

  // The root key file that start reads, which the files' copy leaves out. A backup with files refuses
  // without one.
  readonly rootKeyPath: string | null;

  // The name of each file that the store keeps in the files folder, which the backup must hold. Left
  // out for a distribution that keeps no files.
  readonly listKeptFiles?: (store: Store) => Promise<readonly string[]>;
}

// Copies the store with its keys in a file apart, as an upgrade copy does, so a backup never holds
// the keys of an upgrade copy beside the store.
export async function writeBackup(store: Store, request: BackupRequest): Promise<BackupAnswer> {
  if (!isAbsolute(request.folder)) {
    return {
      kind: 'refused',
      reason: 'not-absolute',
      detail: `${request.folder} is not an absolute path; name the folder by its absolute path`,
    };
  }

  // The store's copy stages in the .partial beside the folder it writes, and with files in a folder
  // it writes the backup's .partial, so each mode checks only the names it uses.
  const used =
    request.filesDir === null
      ? [request.folder, `${request.folder}.partial`]
      : [request.folder, `${request.folder}.partial`, `${request.folder}.partial.partial`];

  if (used.some((path) => existsSync(path))) {
    return {
      kind: 'refused',
      reason: 'folder-exists',
      detail: `${request.folder} or its .partial folder exists; name a new folder`,
    };
  }

  if (!existsSync(dirname(request.folder))) {
    return {
      kind: 'refused',
      reason: 'no-parent',
      detail: `${dirname(request.folder)} does not exist; make it first, or name a folder in one that does`,
    };
  }

  const realFolder = join(realpathSync(dirname(request.folder)), basename(request.folder));

  if (isReservedFolder(realFolder, readStoreNames(request.dataPath))) {
    return {
      kind: 'refused',
      reason: 'folder-reserved',
      detail: `${request.folder} is a name nixie keeps for itself; name another folder`,
    };
  }

  if (request.backupDir !== null && isInside(realFolder, resolveRealPath(request.backupDir))) {
    return {
      kind: 'refused',
      reason: 'folder-reserved',
      detail: `${request.folder} is in ${request.backupDir}, the folder that nixie shares with the backup job, and nixie removes old sets from there; name a folder outside it`,
    };
  }

  if (request.filesDir !== null && isInside(realFolder, resolveRealPath(request.filesDir))) {
    return {
      kind: 'refused',
      reason: 'folder-reserved',
      detail: `${request.folder} is in ${request.filesDir}, the folder reserved for nixie’s files; name a folder outside it`,
    };
  }

  if (request.filesDir !== null && !existsSync(request.filesDir)) {
    return {
      kind: 'refused',
      reason: 'no-files-folder',
      detail: `NIXIE_FILES_DIR names ${request.filesDir}, which does not exist; mount the files' folder there or fix NIXIE_FILES_DIR, or make the folder empty when nixie has kept no files yet, then back up again`,
    };
  }

  if (request.filesDir !== null && !statSync(request.filesDir).isDirectory()) {
    return {
      kind: 'refused',
      reason: 'no-files-folder',
      detail: `NIXIE_FILES_DIR names ${request.filesDir}, which is not a folder; point NIXIE_FILES_DIR at the folder nixie start keeps its files in, then back up again`,
    };
  }

  if (request.filesDir !== null && request.rootKeyPath === null) {
    return {
      kind: 'refused',
      reason: 'no-root-key-path',
      detail: `NIXIE_ROOT_KEY_PATH is unset, so the backup can't tell the root key from the files in ${request.filesDir}; set it to the root key file nixie start reads, then back up again`,
    };
  }

  const rootKey =
    request.filesDir === null || request.rootKeyPath === null
      ? null
      : await readFileIdentity(request.rootKeyPath);

  if (request.filesDir !== null && rootKey === null) {
    return {
      kind: 'refused',
      reason: 'no-root-key',
      detail: `NIXIE_ROOT_KEY_PATH names ${String(request.rootKeyPath)}, where no file is, so the backup can't tell the root key from the files in ${request.filesDir}; set it to the root key file nixie start reads, then back up again`,
    };
  }

  if (request.filesDir === null) {
    const kept = request.listKeptFiles === undefined ? [] : await request.listKeptFiles(store);

    if (kept.length > 0) {
      return {
        kind: 'refused',
        reason: 'files-missing',
        detail: `nixie keeps ${String(kept.length)} files in a folder, and NIXIE_FILES_DIR is unset; set NIXIE_FILES_DIR to the folder nixie start keeps its files in, then back up again`,
      };
    }
  }

  // With the files in a folder, the backup is whole only once they are in it too, so the store's
  // copy goes into the .partial folder that the rename names last.
  const copyFolder = request.filesDir === null ? realFolder : `${realFolder}.partial`;
  const startedAtMs = request.clock.now();

  const mark = await copyStore(store, {
    folder: copyFolder,
    clock: request.clock,
    ids: request.ids,
  });

  const copyMs = request.clock.now() - startedAtMs;

  // After the store, so each file the copied store names was in the folder before the copy began.
  if (request.filesDir !== null) {
    invariant(rootKey !== null, 'a backup with files refuses with no root key');

    const filesDir = request.filesDir;
    const copiedFiles = join(copyFolder, BACKUP_FILES_FOLDER);
    let kept: readonly string[];
    let missing: number;

    try {
      kept =
        request.listKeptFiles === undefined
          ? []
          : await readCopiedNames(copyFolder, request.listKeptFiles);

      await writeFilesCopy(filesDir, copiedFiles, rootKey);

      const files = await readdir(copiedFiles);

      const names = new Set(files);

      missing = kept.filter((name) => !names.has(name)).length;
    } catch (error) {
      rmSync(copyFolder, { recursive: true, force: true });
      throw error;
    }

    if (missing > 0) {
      rmSync(copyFolder, { recursive: true, force: true });

      return {
        kind: 'refused',
        reason: 'files-missing',
        detail: `${filesDir}, which NIXIE_FILES_DIR names, lacks ${String(missing)} of the ${String(kept.length)} files that nixie keeps; put the folder back or fix NIXIE_FILES_DIR, or copy the files back from the files folder of an older backup, then back up again`,
      };
    }

    renameSync(copyFolder, realFolder);
  }

  return { kind: 'written', copyID: mark.copyID, copyMs };
}

// A restore refuses a folder that ends in .partial, and nixie removes or reuses what sits beside the
// store under the store's own name, such as an upgrade copy or what a restore leaves.
function isReservedFolder(folder: string, storeNames: readonly string[]): boolean {
  return folder.endsWith('.partial') || storeNames.some((store) => folder.startsWith(`${store}.`));
}
