import { existsSync, readdirSync, realpathSync, renameSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join } from 'node:path';
import type { BackupAnswer, BackupFilesReport } from '@heynixie/contract/host';
import type { Clock, IDSource } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import type { KeptFile } from '../files-folder/list-missing-files.ts';
import { listMissingInFolder } from '../files-folder/list-missing-in-folder.ts';
import { readStoreFile } from '../opening/read-store-file.ts';
import { COPY_FILES } from '../write-store-copy.ts';
import { BACKUP_FILES_FOLDER } from './constants.ts';
import { copyStore } from './copy-store.ts';
import { isInside } from './is-inside.ts';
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

  // The files whose bytes live in the folder, by the store it reads.
  readonly listKeptFiles: (store: Store) => Promise<readonly KeptFile[]>;
}

type CopiedFiles =
  | { readonly kind: 'copied'; readonly files: BackupFilesReport }
  | { readonly kind: 'refused'; readonly detail: string };

// Copies the store with its keys in a file apart.
export async function writeBackup(store: Store, request: BackupRequest): Promise<BackupAnswer> {
  if (!isAbsolute(request.folder)) {
    return {
      kind: 'refused',
      reason: 'not-absolute',
      detail: `${request.folder} is not an absolute path; name the folder by its absolute path`,
    };
  }

  // The store's copy stages in the .partial beside the folder it writes, which is the backup's own
  // .partial.
  const used = [request.folder, `${request.folder}.partial`, `${request.folder}.partial.partial`];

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

  // The files go in after the store, so the store's copy goes into the .partial folder that the rename
  // names last.
  const copyFolder = `${realFolder}.partial`;
  const startedAtMs = request.clock.now();

  const mark = await copyStore(store, {
    folder: copyFolder,
    clock: request.clock,
    ids: request.ids,
  });

  let copied: CopiedFiles;

  try {
    // The copy, because a transaction on the live store takes the write lock, which another program
    // may hold. After it, so each file the copied store names was in the folder before it began.
    const kept = await readStoreFile(join(copyFolder, COPY_FILES.data), request.listKeptFiles);

    copied = await writeKeptFiles(copyFolder, request.filesDir, kept);

    if (copied.kind === 'copied') {
      renameSync(copyFolder, realFolder);
    }
  } catch (error) {
    rmSync(copyFolder, { recursive: true, force: true });
    throw error;
  }

  if (copied.kind === 'refused') {
    rmSync(copyFolder, { recursive: true, force: true });

    return { kind: 'refused', reason: 'files-missing', detail: copied.detail };
  }

  return {
    kind: 'written',
    copyID: mark.copyID,
    copyMs: request.clock.now() - startedAtMs,
    files: copied.files,
  };
}

// A restore refuses a folder that ends in .partial, and nixie removes or reuses what sits beside the
// store under the store's own name, such as what a restore leaves.
function isReservedFolder(folder: string, storeNames: readonly string[]): boolean {
  return folder.endsWith('.partial') || storeNames.some((store) => folder.startsWith(`${store}.`));
}

// Adds the kept files to the copy, and lists each one that the folder lacks. A folder with none of
// them is the wrong one, or a disk that isn't mounted, so it refuses that one.
async function writeKeptFiles(
  copyFolder: string,
  filesDir: string | null,
  kept: readonly KeptFile[],
): Promise<CopiedFiles> {
  if (filesDir === null) {
    return kept.length === 0
      ? { kind: 'copied', files: { kept: 0, missing: [] } }
      : {
          kind: 'refused',
          detail: `nixie keeps ${String(kept.length)} files in a folder, and NIXIE_FILES_DIR is unset; set NIXIE_FILES_DIR to the folder nixie start keeps its files in, then back up again`,
        };
  }

  const copiedFiles = join(copyFolder, BACKUP_FILES_FOLDER);

  await writeFilesCopy(filesDir, copiedFiles, kept);

  if (kept.length > 0 && readdirSync(copiedFiles).length === 0) {
    return {
      kind: 'refused',
      detail: `${filesDir}, which NIXIE_FILES_DIR names, holds none of the ${String(kept.length)} files that nixie keeps; if you forgot something while the backup ran, back up again; if you restored an older copy, forget again what you forgot after it; otherwise put the folder back or fix NIXIE_FILES_DIR, or copy the files back from the files folder of an older backup, then back up again`,
    };
  }

  const files = await listMissingInFolder({
    filesDir: copiedFiles,
    listKept: () => Promise.resolve(kept),
  });

  return { kind: 'copied', files };
}
