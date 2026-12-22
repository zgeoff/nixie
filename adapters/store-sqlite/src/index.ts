export { openKeywordIndex } from './open-keyword-index.ts';
export type { KeywordIndex, KeywordMatch, KeywordQuery } from './open-keyword-index.ts';
export { openSqliteStore, type OpenStore, type SqliteStoreOptions } from './open-sqlite-store.ts';
export { openWriterLock, type HeldWriterLock, type WriterLock } from './open-writer-lock.ts';
export { sqliteWorkerEntry } from './sqlite/sqlite-worker-entry.ts';
export { restoreStoreCopy, type RestoreRequest } from './restore-store-copy.ts';

export {
  writeExportFile,
  type ExportFileRequest,
  type ExportFileResult,
} from './write-export-file.ts';

export { COPY_FILES, writeStoreCopy, type StoreCopyRequest } from './write-store-copy.ts';
