import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readRejection } from '@heynixie/storage/test-utils';
import { openInlineStore } from './open-inline-store.ts';
import { recordWorkers } from './record-workers.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'open-inline-store-'));

  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  return {
    open: async (log: (event: string) => void = () => {}) => {
      const store = await openInlineStore(join(folder, 'store.db'), { log });

      stack.defer(() => store.close());

      return store;
    },
  };
}

test('it starts no thread', async () => {
  const ctx = setupTest();
  const workers = recordWorkers();

  const store = await ctx.open();

  await store.runMigrations([], 0);

  expect(workers).toBeEmpty();
});

test('it logs a commit hook that threw', async () => {
  const ctx = setupTest();
  const events: string[] = [];

  const store = await ctx.open((event) => {
    events.push(event);
  });

  await store.withWriteTransaction((tx) => {
    tx.queueCommitHook(() => {
      throw new Error('the kettle boiled over');
    });

    return Promise.resolve();
  });

  expect(events).toStrictEqual(['store.commit_hook_failed']);
});

test('it throws when another store holds the data file', async () => {
  const ctx = setupTest();

  await ctx.open();

  const refusal = await readRejection(ctx.open());

  expect(refusal).toMatchObject({ message: expect.stringContaining('the store did not open') });
});
