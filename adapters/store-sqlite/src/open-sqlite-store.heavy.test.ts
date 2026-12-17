import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { demoOwner } from '@heynixie/storage/test-utils';
import { openSqliteStore } from './open-sqlite-store.ts';
import { openTestStore } from './test-utils/open-test-store.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'store-sqlite-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const path = join(folder, 'store.db');

  return {
    folder,
    path,
    open: async (target = path) => {
      const opened = await openSqliteStore(target, { onCommitHookError: () => {} });

      if (opened.kind === 'opened') {
        onTestFinished(() => opened.store.close());
      }

      return opened;
    },
    openStore: () => openTestStore(path, { owners: [demoOwner], onCommitHookError: () => {} }),
    startWriter: async (mode: 'crash' | 'hold') => {
      const child = Bun.spawn(
        [process.execPath, join(import.meta.dir, 'test-utils/run-store-writer.ts'), path, mode],
        { stdout: 'pipe', stderr: 'inherit' },
      );

      onTestFinished(() => {
        child.kill('SIGKILL');
      });

      // The writer prints one line once it has committed or taken the lock, then keeps running.
      const decoder = new TextDecoder();

      let output = '';

      for await (const chunk of child.stdout) {
        output += decoder.decode(chunk, { stream: true });

        if (output.includes('\n')) {
          break;
        }
      }

      return {
        firstLine: output.split('\n')[0] ?? '',
        kill: async () => {
          child.kill('SIGKILL');

          await child.exited;
        },
      };
    },
  };
}

test('it keeps a transaction committed before the writer process was killed', async () => {
  const ctx = setupTest();

  const writer = await ctx.startWriter('crash');

  await writer.kill();

  const store = await ctx.openStore();

  const items = await store.withReadTransaction((tx) =>
    demoOwner.toTables(tx).selectFrom('demo_items').selectAll().execute(),
  );

  expect({ firstLine: writer.firstLine, items }).toStrictEqual({
    firstLine: 'committed',
    items: [{ id: 'item-1', label: 'committed before the crash' }],
  });
});

test('it returns locked while another process holds the store', async () => {
  const ctx = setupTest();

  const writer = await ctx.startWriter('hold');

  expect({ firstLine: writer.firstLine, opened: await ctx.open() }).toStrictEqual({
    firstLine: 'holding',
    opened: { kind: 'locked', path: ctx.path },
  });
});

test('it opens the store once the process that held it has died', async () => {
  const ctx = setupTest();

  const writer = await ctx.startWriter('hold');

  await writer.kill();

  const actual = await ctx.open();

  expect(actual).toMatchObject({ kind: 'opened' });
});

test('it returns locked through a symlink while another process holds the store', async () => {
  const ctx = setupTest();

  await ctx.startWriter('hold');

  const link = join(ctx.folder, 'link.db');

  symlinkSync(ctx.path, link);

  const actual2 = await ctx.open(link);

  expect(actual2).toStrictEqual({ kind: 'locked', path: link });
});

test('it ends the process after an open that fails on a file that is not a database', async () => {
  const ctx = setupTest();

  writeFileSync(
    ctx.path,
    'this file holds text and no SQLite header, and it is long enough to read',
  );

  const child = Bun.spawn(
    [process.execPath, join(import.meta.dir, 'test-utils/run-store-writer.ts'), ctx.path, 'open'],
    { stdout: 'pipe', stderr: 'ignore' },
  );

  onTestFinished(() => {
    child.kill('SIGKILL');
  });

  // A worker left running keeps the child alive, so the test's timeout fails it.
  const exitCode = await child.exited;

  const output = await new Response(child.stdout).text();

  expect({ exitCode, output }).toStrictEqual({ exitCode: 1, output: 'unreadable\n' });
}, 15_000);
