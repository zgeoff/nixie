export { createUpgradeCopy, type UpgradeCopy } from './backup/create-upgrade-copy.ts';

export {
  readFoldersIssue,
  type FoldersIssue,
  type GuardedFolders,
} from './backup/read-folders-issue.ts';

export { readWayBack, type RefusedStart } from './backup/read-way-back.ts';
export { restoreBackup } from './backup/restore-backup.ts';
export type { BackupRestoreRequest, RestoredBackup } from './backup/types.ts';
export { writeBackup, type BackupRequest } from './backup/write-backup.ts';
export type { UpgradeCopyRequest } from './backup/write-upgrade-copy.ts';

export {
  checkStoreCopy,
  type CheckedCopy,
  type CopyCheckOptions,
} from './staging/check-store-copy.ts';

export {
  createBackupSource,
  type BackupPlaces,
  type BackupSourceDeps,
} from './staging/create-backup-source.ts';

export { copyStore, type StagedCopyRequest } from './staging/copy-store.ts';
export { createFolderStaging, type FolderStagingOptions } from './staging/create-folder-staging.ts';
export { createFilesFolder } from './files-folder/create-files-folder.ts';
export { openNodeFolder } from './files-folder/open-node-folder.ts';
export { readOutage } from './heartbeat/read-outage.ts';
export { startHeartbeat, type HeartbeatOptions } from './heartbeat/start-heartbeat.ts';
export { checkDataFile } from './opening/check-data-file.ts';
export { openInstalledStore, type InstalledStoreOptions } from './opening/open-installed-store.ts';
export { isLockError } from './sqlite/is-lock-error.ts';
export { openKeywordIndex } from './open-keyword-index.ts';
export type { KeywordIndex, KeywordMatch, KeywordQuery } from './open-keyword-index.ts';
export { openNewStore } from './opening/open-new-store.ts';
export { openRootKeyRing } from './opening/open-root-key-ring.ts';
export { openSqliteStore, type SqliteStoreOptions } from './open-sqlite-store.ts';
export type { OpenStore, SqliteStore } from './open-reported-store.ts';

export {
  createDiskCheck,
  type DiskCheckOptions,
  type ReadVolume,
} from './checks/create-disk-check.ts';

export { createFilesCheck } from './checks/create-files-check.ts';
export { countMissingInFolder, type KeptFolder } from './files-folder/count-missing-in-folder.ts';
export { createStoreCheck } from './checks/create-store-check.ts';
export { openWriterLock, type HeldWriterLock, type WriterLock } from './open-writer-lock.ts';
export { sqliteWorkerEntry } from './sqlite/sqlite-worker-entry.ts';
export { restoreStoreCopy, type RestoreRequest } from './restore-store-copy.ts';
export { makeExportFileWriter, type ExportPlaces } from './export-file/make-export-file-writer.ts';
export type { StoreFiles } from './opening/types.ts';
export { COPY_FILES, writeStoreCopy, type StoreCopyRequest } from './write-store-copy.ts';
