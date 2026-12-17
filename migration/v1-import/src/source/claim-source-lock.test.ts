import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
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

test('it claims the source again once the holder releases it', () => {
  const ctx = setupTest();
  const first = claimSourceLock(ctx.dataDir);

  first?.release();
  const second = claimSourceLock(ctx.dataDir);

  onTestFinished(() => second?.release());

  expect(second).not.toBeNull();
});
