import { toErrorFields } from '@heynixie/logger';
import type { Log } from '@heynixie/logger';
import { openReportedStore } from './open-reported-store.ts';
import type { OpenStore, ReportedStoreOptions } from './open-reported-store.ts';

export interface SqliteStoreOptions extends Pick<
  ReportedStoreOptions,
  'writerLock' | 'busyTimeoutMs' | 'installation'
> {
  // Gets a line for each commit hook that threw, and one when the store's thread ends on its own. The
  // write that queued the hook still returns its result.
  readonly log: Log;
}

// Opens the store, and holds its writer lock until it closes.
export async function openSqliteStore(
  path: string,
  options: SqliteStoreOptions,
): Promise<OpenStore> {
  const { log, ...rest } = options;

  const opened = await openReportedStore(path, {
    ...rest,
    onCommitHookError: (error) => {
      log('store.commit_hook_failed', { ...toErrorFields(error) }, 'error');
    },
  });

  if (opened.kind === 'opened') {
    void logEnd(opened.store.ended, log);
  }

  return opened;
}

async function logEnd(ended: Promise<void>, log: Log): Promise<void> {
  await ended;

  log('store.ended', {}, 'error');
}
