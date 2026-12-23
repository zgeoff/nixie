import { onTestFinished } from 'bun:test';
import type { TestStoreSetup } from '@heynixie/storage/test-utils';
import { openReportedStore } from '../open-reported-store.ts';
import type { SqliteStore } from '../open-reported-store.ts';

// Opens the store at path and migrates it with the setup's owners, and closes it when the test
// finishes. Throws when the store is locked or unreadable, or a migration is refused.
export async function openTestStore(path: string, setup: TestStoreSetup): Promise<SqliteStore> {
  const opened = await openReportedStore(path, { onCommitHookError: setup.onCommitHookError });

  if (opened.kind !== 'opened') {
    throw new Error(`the store did not open: ${opened.kind}`);
  }

  onTestFinished(() => opened.store.close());

  const migrated = await opened.store.runMigrations(setup.owners, 0);

  if (migrated.kind === 'refused') {
    throw new Error(
      `the store did not migrate: ${migrated.owner} ${migrated.reason}: ${migrated.detail}`,
    );
  }

  return opened.store;
}
