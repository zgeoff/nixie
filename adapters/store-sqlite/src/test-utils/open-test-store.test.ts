import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { demoOwner, readRejection } from '@heynixie/storage/test-utils';
import { openTestStore } from './open-test-store.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'open-test-store-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  return { path: join(folder, 'store.db') };
}

test("it returns an open store migrated with the setup's owners", async () => {
  const ctx = setupTest();

  const store = await openTestStore(ctx.path, { owners: [demoOwner], onCommitHookError: () => {} });

  const items = await store.withReadTransaction((tx) =>
    demoOwner.toTables(tx).selectFrom('demo_items').selectAll().execute(),
  );

  expect(items).toStrictEqual([]);
});

test('it throws when the store is locked', async () => {
  const ctx = setupTest();

  await openTestStore(ctx.path, { owners: [], onCommitHookError: () => {} });

  const refusal = await readRejection(
    openTestStore(ctx.path, { owners: [], onCommitHookError: () => {} }),
  );

  expect(refusal).toMatchObject({
    message: expect.stringContaining('the store did not open: locked'),
  });
});
