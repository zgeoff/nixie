import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { demoOwner, readRejection, seedEmptyTable, seedItems } from '@heynixie/storage/test-utils';
import { openBusyReader } from './open-busy-reader.ts';
import { openTestStore } from './open-test-store.ts';

async function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'open-busy-reader-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const path = join(folder, 'store.db');

  const store = await openTestStore(path, { owners: [demoOwner], onCommitHookError: () => {} });

  await store.withWriteTransaction(async (tx) => {
    await seedItems(demoOwner.toTables(tx), { id: 'item-1', label: null });
  });

  return {
    path,
    store,
    removeItems: () =>
      store.withWriteTransaction(async (tx) => {
        await seedEmptyTable(demoOwner.toTables(tx), 'demo_items');
      }),
  };
}

test('it makes scrub throw while the reader is held', async () => {
  const ctx = await setupTest();

  const reader = openBusyReader(ctx.path);

  onTestFinished(() => {
    reader.release();
  });

  await ctx.removeItems();

  const refusal = await readRejection(ctx.store.scrub());

  expect(refusal).toMatchObject({
    message: expect.stringContaining('a reader kept the write-ahead log from being cleared'),
  });
});

test('it lets scrub succeed after release', async () => {
  const ctx = await setupTest();

  const reader = openBusyReader(ctx.path);

  onTestFinished(() => {
    reader.release();
  });

  await ctx.removeItems();

  reader.release();

  const [scrubbed] = await Promise.allSettled([ctx.store.scrub()]);

  expect(scrubbed).toStrictEqual({ status: 'fulfilled', value: undefined });
});

test('it does nothing on a second release', async () => {
  const ctx = await setupTest();

  const reader = openBusyReader(ctx.path);

  reader.release();

  expect(() => {
    reader.release();
  }).not.toThrow();
});
