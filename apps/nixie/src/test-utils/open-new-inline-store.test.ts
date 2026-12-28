import { expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { createTestStack } from './create-test-stack.ts';
import { openNewInlineStore } from './open-new-inline-store.ts';

async function setupTest() {
  const stack = createTestStack();

  const folder = await mkdtemp(join(tmpdir(), 'nixie-new-inline-'));

  stack.defer(() => rm(folder, { recursive: true, force: true }));

  const files = { dataPath: join(folder, 'nixie.db'), rootKeyPath: join(folder, 'root.key') };

  return {
    files,
    writeKey: () =>
      writeFile(files.rootKeyPath, crypto.getRandomValues(new Uint8Array(32)), { mode: 0o600 }),
    open: async () => {
      const opened = await openNewInlineStore(files, { log: throwHookFailure });

      stack.defer(() => opened.store.close());
    },
  };
}

test('it creates a private store for a fresh installation', async () => {
  const ctx = await setupTest();

  await ctx.writeKey();
  await ctx.open();

  const file = await stat(ctx.files.dataPath);

  expect(file.mode & 0o777).toBe(0o600);
});

test('it leaves an existing file untouched', async () => {
  const ctx = await setupTest();

  await ctx.writeKey();

  await writeFile(ctx.files.dataPath, 'existing');

  const opened = ctx.open();

  await expect(opened).rejects.toMatchObject({ code: 'EEXIST' });

  const text = await readFile(ctx.files.dataPath, 'utf8');

  expect(text).toBe('existing');
});

test('it rejects a missing key before creating the database', async () => {
  const ctx = await setupTest();

  const opened = ctx.open();

  await expect(opened).rejects.toThrow(`put the 32-byte root key at ${ctx.files.rootKeyPath}`);

  expect(existsSync(ctx.files.dataPath)).toBeFalse();
});

test('it explains a wrong key length before creating the database', async () => {
  const ctx = await setupTest();

  await writeFile(ctx.files.rootKeyPath, new Uint8Array(12), { mode: 0o600 });

  const opened = ctx.open();

  await expect(opened).rejects.toThrow(
    `the root key at ${ctx.files.rootKeyPath} holds 12 bytes; it must hold exactly 32`,
  );

  expect(existsSync(ctx.files.dataPath)).toBeFalse();
});
