import { toErrorFields } from '@heynixie/logger';
import type { Log } from '@heynixie/logger';
import { openReportedStore } from './open-reported-store.ts';
import type { OpenStore, ReportedStoreOptions } from './open-reported-store.ts';

export interface SqliteStoreOptions extends Pick<ReportedStoreOptions, 'writerLock'> {
  // Gets a line for each commit hook that threw. The write that queued the hook still returns its
  // result.
  readonly log: Log;
}

// Opens the store, and holds its writer lock until it closes.
export function openSqliteStore(path: string, options: SqliteStoreOptions): Promise<OpenStore> {
  const { log, ...rest } = options;

  return openReportedStore(path, {
    ...rest,
    onCommitHookError: (error) => {
      log('store.commit_hook_failed', { ...toErrorFields(error) }, 'error');
    },
  });
}
