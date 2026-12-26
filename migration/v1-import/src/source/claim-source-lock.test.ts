import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { claimSourceLock } from './claim-source-lock.ts';

function setupTest() {
  const dataDir = mkdtempSync(join(tmpdir(), 'v1-import-lock-'));

  onTestFinished(() => {
    rmSync(dataDir, { recursive: true, force: true });
  });

  return { dataDir };
}

test('it detects a replacement folder even when both folders have a lock', () => {
  const ctx = setupTest();
  const first = claimSourceLock(ctx.dataDir);

  onTestFinished(() => first?.release());
  rmdirSync(ctx.dataDir);
  mkdirSync(ctx.dataDir);

  const second = claimSourceLock(ctx.dataDir);

  onTestFinished(() => second?.release());

  expect([first?.probeCurrent(), second?.probeCurrent()]).toStrictEqual([false, true]);
});

test('it claims the source again once the holder releases it', () => {
  const ctx = setupTest();
  const first = claimSourceLock(ctx.dataDir);

  first?.release();
  const second = claimSourceLock(ctx.dataDir);

  onTestFinished(() => second?.release());

  expect(second).not.toBeNull();
});
