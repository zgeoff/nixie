export { checkDataFile } from './opening/check-data-file.ts';
export { openInstalledStore, type InstalledStoreOptions } from './opening/open-installed-store.ts';
export { openKeywordIndex } from './open-keyword-index.ts';
export type { KeywordIndex, KeywordMatch, KeywordQuery } from './open-keyword-index.ts';
export { openNewStore } from './opening/open-new-store.ts';
export { openRootKeyRing } from './opening/open-root-key-ring.ts';
export { openSqliteStore, type SqliteStoreOptions } from './open-sqlite-store.ts';
export type { OpenStore, SqliteStore } from './open-reported-store.ts';
export { createDiskCheck, type DiskCheckOptions } from './checks/create-disk-check.ts';
export { createStoreCheck } from './checks/create-store-check.ts';
export { openWriterLock, type HeldWriterLock, type WriterLock } from './open-writer-lock.ts';
export { sqliteWorkerEntry } from './sqlite/sqlite-worker-entry.ts';
export { restoreStoreCopy, type RestoreRequest } from './restore-store-copy.ts';

export {
  writeExportFile,
  type ExportFileRequest,
  type ExportFileResult,
} from './write-export-file.ts';

export type { StoreFiles } from './opening/types.ts';
export { COPY_FILES, writeStoreCopy, type StoreCopyRequest } from './write-store-copy.ts';
