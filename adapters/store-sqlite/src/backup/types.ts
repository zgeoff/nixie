import type { BackupFilesReport } from '@heynixie/contract/host';
import type { Clock, Log } from '@heynixie/kernel';
import type { openSqliteStore } from '../open-sqlite-store.ts';
import type { HeldWriterLock, openWriterLock } from '../open-writer-lock.ts';
import type { InstalledStoreOptions } from '../opening/open-installed-store.ts';
import type { CheckedFile } from '../opening/types.ts';
import type { restoreStoreCopy } from '../restore-store-copy.ts';
import type { BackupRequest } from './write-backup.ts';
import type { writeMissingFiles } from './write-missing-files.ts';

export interface BackupRestoreRequest
  extends Pick<BackupRequest, 'listKeptFiles'>, Pick<InstalledStoreOptions, 'features' | 'roles'> {
  // The backup's folder, which may be relative to where the caller runs.
  readonly from: string;
  readonly dataPath: string;

  // The folder the files' bytes live in, or null when they live in the store.
  readonly filesDir: string | null;

  // The root key file that start reads, or null when it isn't set.
  readonly rootKeyPath: string | null;
  readonly isConfirmed: boolean;

  // Takes each line about what the restore loses, brings back or adds, before anything changes, and
  // one that says where a damaged store went.
  readonly warn: (line: string) => void;
  readonly log: Log;
  readonly clock: Clock;
}

// The steps that touch the disk, in the order a restore takes them.
export interface RestoreSteps {
  readonly openLock: typeof openWriterLock;

  // Opens the store at the data path, to check that no other program uses it.
  readonly openStore: typeof openSqliteStore;
  readonly restoreCopy: typeof restoreStoreCopy;

  // Adds the backup's files that the files' folder lacks, before the swap.
  readonly writeMissingFiles: typeof writeMissingFiles;

  // Renames the restored store over the one at the data path, in one step.
  readonly moveStore: (from: string, to: string) => void;
}

export type RestoredBackup =
  | { readonly kind: 'restored'; readonly files: BackupFilesReport }
  | { readonly kind: 'refused'; readonly reason: string; readonly detail: string };

export type RefusedRestore = Extract<RestoredBackup, { kind: 'refused' }>;

// How far a restore got, for the words of one that failed.
export interface RestoreProgress {
  // The end of a restore whose store is in place.
  restored: RestoredBackup | null;
}

export interface BackupFiles {
  readonly from: string;
  readonly backupData: string;

  readonly backupKeys: string;
  readonly hasLive: boolean;

  // The backup's files and the folder they go into, or null when the backup holds none.
  readonly filesCopy: { readonly from: string; readonly to: string } | null;
}

// What a restore works with once it holds the writer lock.
export interface RestoreWork {
  readonly request: BackupRestoreRequest;
  readonly steps: RestoreSteps;
  readonly progress: RestoreProgress;
  readonly lock: HeldWriterLock;
  readonly destination: CheckedFile | null;
  readonly files: BackupFiles;
}
