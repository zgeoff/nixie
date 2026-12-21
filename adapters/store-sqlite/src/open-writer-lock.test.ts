import { expect, onTestFinished, test } from 'bun:test';
import { existsSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import invariant from 'tiny-invariant';
import { openSqliteStore } from './open-sqlite-store.ts';
import { openWriterLock } from './open-writer-lock.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'writer-lock-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const path = join(folder, 'store.db');

  return {
    folder,
    path,
    holdLock: (target = path) => {
      const lock = openWriterLock(target);

      invariant(lock.kind === 'held', `the lock was not taken: ${lock.kind}`);

      onTestFinished(() => {
        lock.release();
      });

      return lock;
    },
    open: async (options: Partial<Parameters<typeof openSqliteStore>[1]> = {}) => {
      const opened = await openSqliteStore(path, { onCommitHookError: () => {}, ...options });

      if (opened.kind === 'opened') {
        onTestFinished(() => opened.store.close());
      }

      return opened;
    },
  };
}

test('it holds the lock on a path with no store yet, so an open there is locked', async () => {
  const ctx = setupTest();

  ctx.holdLock();

  const opened = await ctx.open();

  expect({ kind: opened.kind, hasStore: existsSync(ctx.path) }).toStrictEqual({
    kind: 'locked',
    hasStore: false,
  });
});

test('it returns locked while an open store holds the path', async () => {
  const ctx = setupTest();

  await ctx.open();

  expect(openWriterLock(ctx.path)).toStrictEqual({ kind: 'locked', path: ctx.path });
});

test('it keeps the lock held through a store that opens and closes under it', async () => {
  const ctx = setupTest();
  const lock = ctx.holdLock();

  const under = await ctx.open({ writerLock: lock });

  invariant(under.kind === 'opened', `the store did not open under the lock: ${under.kind}`);

  await under.store.close();

  const opened = await ctx.open();

  expect(opened.kind).toBe('locked');
});

test('it frees the path for an open once released', async () => {
  const ctx = setupTest();
  const lock = openWriterLock(ctx.path);

  invariant(lock.kind === 'held', 'the lock was taken');

  lock.release();

  const opened = await ctx.open();

  expect(opened.kind).toBe('opened');
});

test('it names the real path through a symlinked folder', () => {
  const ctx = setupTest();
  const linked = join(ctx.folder, 'linked');

  symlinkSync(ctx.folder, linked);

  const lock = ctx.holdLock(join(linked, 'store.db'));

  expect(lock.realPath).toBe(join(realpathSync(ctx.folder), 'store.db'));
});
