import { toErrorFields } from '@heynixie/logger';
import type { Log } from '@heynixie/logger';
import invariant from 'tiny-invariant';
import { openReportedStore } from '../open-reported-store.ts';
import type { SqliteStore } from '../open-reported-store.ts';
import { buildInlineDialect } from '../sqlite/build-inline-dialect.ts';

interface InlineStoreOptions {
  readonly log: Log;
}

// Opens the data file as nixie does, with its writer lock and its write-ahead log, and runs each
// query on the test's own thread. A query takes half as long with no thread to wake, and most of the
// time of a test that starts nixie goes on its queries. The caller closes the store.
export async function openInlineStore(
  dataPath: string,
  options: InlineStoreOptions,
): Promise<SqliteStore> {
  const opened = await openReportedStore(dataPath, {
    buildDialect: buildInlineDialect,
    onCommitHookError: (error) => {
      options.log('store.commit_hook_failed', { ...toErrorFields(error) }, 'error');
    },
  });

  invariant(opened.kind === 'opened', () => `the store did not open: ${JSON.stringify(opened)}`);

  return opened.store;
}
