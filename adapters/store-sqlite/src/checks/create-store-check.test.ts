import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { demoOwner, readRejection } from '@heynixie/storage/test-utils';
import { openTestStore } from '../test-utils/open-test-store.ts';
import { createStoreCheck } from './create-store-check.ts';

async function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'store-check-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const store = await openTestStore(join(folder, 'store.db'), {
    owners: [demoOwner],
    onCommitHookError: () => {},
  });

  return { store, signal: new AbortController().signal };
}

test('it is ready when the store reads', async () => {
  const ctx = await setupTest();
  const report = await createStoreCheck(ctx.store).check(ctx.signal);

  expect(report).toStrictEqual({ isReady: true });
});

test('it throws when the store is closed', async () => {
  const ctx = await setupTest();

  await ctx.store.close();

  const rejection = await readRejection(createStoreCheck(ctx.store).check(ctx.signal));

  expect(rejection).toBeInstanceOf(Error);
});

test('it is ready at once while the store copies, and waits for no read', async () => {
  const check = createStoreCheck({
    isCopying: () => true,
    readLineID: () => Promise.withResolvers<never>().promise,
  });

  const report = await check.check(new AbortController().signal);

  expect(report).toStrictEqual({ isReady: true });
});
