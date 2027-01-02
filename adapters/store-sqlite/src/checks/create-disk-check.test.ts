import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDiskCheck } from './create-disk-check.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'disk-check-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  return {
    folder,
    signal: new AbortController().signal,

    // The report on volumes of 1,000 blocks, by the blocks that are free on each.
    readReport: (free: Readonly<Record<string, number>>) => {
      const check = createDiskCheck({ paths: Object.keys(free), fullPercent: 90 }, (path) =>
        Promise.resolve({ blocks: 1000, bavail: free[path] ?? 0 }),
      );

      return check.check(new AbortController().signal, () =>
        Promise.reject(new Error('this check reads no store')),
      );
    },
  };
}

test('it reports ready under 90% full', async () => {
  const ctx = setupTest();

  const report = await ctx.readReport({ '/data/nixie.db': 101 });

  expect(report).toStrictEqual({ isReady: true });
});

test('it reports unready at 90% full', async () => {
  const ctx = setupTest();

  const report = await ctx.readReport({ '/data/nixie.db': 100 });

  expect(report).toStrictEqual({
    isReady: false,
    issues: [
      { key: 'full', text: 'The volume that holds nixie.db is 90% full.', needsUser: false },
    ],
  });
});

test('it names the fullest volume of several', async () => {
  const ctx = setupTest();

  const report = await ctx.readReport({ '/data/nixie.db': 80, '/files/kept': 20, '/old': 70 });

  expect(report).toStrictEqual({
    isReady: false,
    issues: [{ key: 'full', text: 'The volume that holds kept is 98% full.', needsUser: false }],
  });
});

test('it reads the volume of a missing folder from the folder above it', async () => {
  const ctx = setupTest();
  const check = createDiskCheck({ paths: [join(ctx.folder, 'not', 'yet')], fullPercent: 101 });

  const report = await check.check(ctx.signal, () =>
    Promise.reject(new Error('this check reads no store')),
  );

  expect(report).toStrictEqual({ isReady: true });
});

test('it notes a volume that tells no size, and still reports another that is full', async () => {
  const ctx = setupTest();

  const volumes = new Map([
    ['/data/nixie.db', { blocks: 1000, bavail: 500 }],
    ['/old/nixie.db', { blocks: 1000, bavail: 10 }],
  ]);

  const checkPaths = (paths: readonly string[]) =>
    createDiskCheck({ paths, fullPercent: 90 }, (path) =>
      Promise.resolve(volumes.get(path) ?? { blocks: 0, bavail: 0 }),
    ).check(ctx.signal, () => Promise.reject(new Error('this check reads no store')));

  const roomy = await checkPaths(['/data/nixie.db', '/mounted/kept']);
  const full = await checkPaths(['/old/nixie.db', '/mounted/kept']);

  expect({ roomy, full }).toStrictEqual({
    roomy: { isReady: true, note: "the volume that holds kept doesn't tell its size" },
    full: {
      isReady: false,
      issues: [
        { key: 'full', text: 'The volume that holds nixie.db is 99% full.', needsUser: false },
      ],
    },
  });
});
