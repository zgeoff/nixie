import { Database } from 'bun:sqlite';
import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { demoOwner, readRejection } from '@heynixie/storage/test-utils';
import { waitFor } from '@zgeoff/testing';
import type { SqliteStore } from '../open-reported-store.ts';
import { openTestStore } from '../test-utils/open-test-store.ts';
import { writeDamagedPage } from '../test-utils/write-damaged-page.ts';
import { createStoreCheck } from './create-store-check.ts';
import { readStoreDamage } from './read-store-damage.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'store-check-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const dataPath = join(folder, 'store.db');

  const signal = new AbortController().signal;

  return {
    dataPath,
    openStore: () => openTestStore(dataPath, { owners: [demoOwner], onCommitHookError: () => {} }),
    createCheck: (store: SqliteStore) => {
      const created = createStoreCheck(store);

      const check = () =>
        created.check(signal, () => Promise.reject(new Error('this check reads no store')));

      return {
        check,
        hasLooked: created.hasLooked,

        // Checks once, then waits until the read that it started has ended.
        checkWhole: async () => {
          await check();

          await waitFor(() => {
            expect(created.hasLooked()).toBeTrue();
          });
        },
      };
    },
  };
}

test('it is ready once it has read the whole store', async () => {
  const ctx = setupTest();

  const store = await ctx.openStore();

  const part = ctx.createCheck(store);

  await part.checkWhole();

  const report = await part.check();

  expect(report).toStrictEqual({ isReady: true });
});

test('it answers while it still reads the whole store, and says that it has not looked', async () => {
  const ctx = setupTest();

  const store = await ctx.openStore();

  const part = ctx.createCheck(store);

  const report = await part.check();

  expect({ report, hasLooked: part.hasLooked() }).toStrictEqual({
    report: { isReady: true },
    hasLooked: false,
  });
});

test.each([
  {
    title: 'an index',
    damaged: 'sqlite_autoindex_demo_items_1',
    reason: /^The integrity check of the store found \d+ problems?\.$/u,
  },
  {
    title: 'a table',
    damaged: 'demo_items',
    reason: /^The integrity check of the store found damage that it could not read past\.$/u,
  },
])('it tells of a damaged page of $title that the store opens with', async (row) => {
  const ctx = setupTest();

  const whole = await ctx.openStore();

  await whole.close();

  writeDamagedPage(ctx.dataPath, row.damaged);

  const store = await ctx.openStore();

  const part = ctx.createCheck(store);

  await part.checkWhole();

  const report = await part.check();

  expect(report).toStrictEqual({
    isReady: false,
    issues: [{ key: 'damage', text: expect.stringMatching(row.reason), needsUser: true }],
  });
});

test('it throws after it could not read the whole store, until a later read can', async () => {
  const ctx = setupTest();

  const store = await ctx.openStore();

  const awayPath = `${ctx.dataPath}-away`;
  const part = ctx.createCheck({ ...store, readDamage: () => readStoreDamage(awayPath) });

  await part.checkWhole();

  const back = new Database(awayPath);

  back.run('create table seeds (name text)');
  back.close();

  const rejection = await readRejection(part.check());
  const report = await waitFor(() => part.check());

  expect({ rejection, report }).toStrictEqual({
    rejection: expect.any(Error),
    report: { isReady: true },
  });
});

test('it throws when the store is closed', async () => {
  const ctx = setupTest();

  const store = await ctx.openStore();

  await store.close();

  const rejection = await readRejection(ctx.createCheck(store).check());

  expect(rejection).toBeInstanceOf(Error);
});
