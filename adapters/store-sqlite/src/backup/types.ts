import type { Clock, IDSource, Log } from '@heynixie/kernel';
import type { openSqliteStore } from '../open-sqlite-store.ts';
import type { HeldWriterLock, openWriterLock } from '../open-writer-lock.ts';
import type { restoreStoreCopy } from '../restore-store-copy.ts';
import type { writeStoreCopy } from '../write-store-copy.ts';
import type { readEveryByte } from './read-every-byte.ts';
import type { Volume } from './read-volume.ts';
import type { removeStagedSets } from './remove-staged-sets.ts';
import type { writeMissingFiles } from './write-missing-files.ts';

export interface UpgradeCopyRequest {
  readonly dataPath: string;
  readonly clock: Clock;
  readonly ids: IDSource;
  readonly log: Log;

  // What the volume that holds the folder has free. Left out, it asks the volume.
  readonly readVolume?: (folder: string) => Volume;
}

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

  // Reads the whole store at the data path, before anything opens it for writing.
  readonly readBytes: typeof readEveryByte;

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

export type RestoredBackup =
  | {
      readonly kind: 'restored';

      // Work may have run since the backup, so nixie starts held.
      readonly isHeld: boolean;
    }
  | { readonly kind: 'refused'; readonly reason: string; readonly detail: string };

export type RefusedRestore = Extract<RestoredBackup, { kind: 'refused' }>;

// How far a restore got, for the words of one that failed.
export interface RestoreProgress {
  // The sets for the backup job may be gone.
  isClearingSets: boolean;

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
  readonly files: BackupFiles;
}
