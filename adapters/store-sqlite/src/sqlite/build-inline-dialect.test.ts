import { onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  commitScopeCases,
  migrationRunnerCases,
  storeContractCases,
} from '@heynixie/storage/test-utils';
import type { TestStoreSetup } from '@heynixie/storage/test-utils';
import invariant from 'tiny-invariant';
import { openReportedStore } from '../open-reported-store.ts';
import { buildInlineDialect } from './build-inline-dialect.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'inline-dialect-'));

  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  return {
    open: async (setup: TestStoreSetup) => {
      const opened = await openReportedStore(join(folder, 'store.db'), {
        buildDialect: buildInlineDialect,
        onCommitHookError: setup.onCommitHookError,
      });

      invariant(opened.kind === 'opened', () => `the store did not open: ${opened.kind}`);

      stack.defer(() => opened.store.close());

      const migrated = await opened.store.runMigrations(setup.owners, 0);

      invariant(migrated.kind !== 'refused', () => `no migration: ${JSON.stringify(migrated)}`);

      return opened.store;
    },
  };
}

// The same cases as the store on its own thread, so a test on this one proves the same.
test.each([...storeContractCases, ...commitScopeCases, ...migrationRunnerCases])(
  '#buildInlineDialect $name',
  (storeCase) => {
    const ctx = setupTest();

    return storeCase.run(ctx.open);
  },
);
