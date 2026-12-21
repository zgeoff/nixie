import { existsSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { KEY_TABLES, LOG_SEQ } from '@heynixie/events';
import type { Clock, IDSource } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import type { StoreCopyRequest } from '@heynixie/store-sqlite';
import type { BackupAnswer } from '../host/host-contract.ts';

export interface BackupRequest {
  // A new folder, by its absolute path.
  readonly folder: string;
  readonly dataPath: string;
  readonly clock: Clock;
  readonly ids: IDSource;

  // The adapter's copy, which the command or start passes in.
  readonly writeCopy: (store: Store, request: StoreCopyRequest) => Promise<void>;
}

// Copies the store with its keys in a file apart, as an upgrade copy does, so a backup never holds
// the keys of an upgrade copy beside the store. Once the copy is whole, it records the backup beside
// the data file, for the health check to read.
export async function writeBackup(store: Store, request: BackupRequest): Promise<BackupAnswer> {
  if (!isAbsolute(request.folder)) {
    return {
      kind: 'refused',
      reason: 'not-absolute',
      detail: `${request.folder} is not an absolute path; name the folder by its absolute path`,
    };
  }

  if (existsSync(request.folder) || existsSync(`${request.folder}.partial`)) {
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

  const copyID = request.ids.uuid();
  const takenAtMs = request.clock.now();

  await request.writeCopy(store, {
    folder: request.folder,
    copyID,
    takenAtMs,
    apart: KEY_TABLES,
    seqFrom: LOG_SEQ,
    lineID: request.ids.uuid(),
  });

  const copyMs = request.clock.now() - takenAtMs;

  writeBackupRecord(`${request.dataPath}.last-backup`, {
    version: 1,
    copyID,
    takenAtMs,
    folder: request.folder,
  });

  return { kind: 'written', copyID, copyMs };
}

// A restore refuses a folder that ends in .partial, and nixie removes or reuses what sits beside the
// store under the store's own name, such as an upgrade copy or what a restore leaves.
function isReservedFolder(folder: string, storeNames: readonly string[]): boolean {
  return folder.endsWith('.partial') || storeNames.some((store) => folder.startsWith(`${store}.`));
}

// The store's path as named and with every symlink resolved, each through its real folder.
function readStoreNames(dataPath: string): readonly string[] {
  return [join(realpathSync(dirname(dataPath)), basename(dataPath)), realpathSync(dataPath)];
}

interface BackupRecord {
  readonly version: 1;
  readonly copyID: string;
  readonly takenAtMs: number;
  readonly folder: string;
}

// Written whole by a rename, so a reader never meets half a record.
function writeBackupRecord(path: string, record: BackupRecord): void {
  const partial = `${path}.partial`;

  writeFileSync(partial, `${JSON.stringify(record)}\n`, { mode: 0o600 });
  renameSync(partial, path);
}
