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

      return check.check(new AbortController().signal);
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
    reason: 'the volume that holds nixie.db is 90% full',
  });
});

test('it names the fullest volume of several', async () => {
  const ctx = setupTest();

  const report = await ctx.readReport({ '/data/nixie.db': 80, '/files/kept': 20, '/old': 70 });

  expect(report).toStrictEqual({
    isReady: false,
    reason: 'the volume that holds kept is 98% full',
  });
});

test('it reads the volume of a missing folder from the folder above it', async () => {
  const ctx = setupTest();
  const check = createDiskCheck({ paths: [join(ctx.folder, 'not', 'yet')], fullPercent: 101 });

  const report = await check.check(ctx.signal);

  expect(report).toStrictEqual({ isReady: true });
});
