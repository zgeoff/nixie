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

test('it refuses a second lock on a source another process holds', async () => {
  const ctx = setupTest();

  const holder = Bun.spawn(
    [
      'bun',
      '-e',
      `import { claimSourceLock } from '${import.meta.dir}/claim-source-lock.ts'; claimSourceLock(process.argv[1]); console.log('held'); await Bun.sleep(5000);`,
      ctx.dataDir,
    ],
    { stdout: 'pipe' },
  );

  onTestFinished(() => {
    holder.kill();
  });

  await holder.stdout.getReader().read();

  expect(claimSourceLock(ctx.dataDir)).toBeNull();
});

test('it claims the source again once the holder releases it', () => {
  const ctx = setupTest();
  const first = claimSourceLock(ctx.dataDir);

  first?.release();
  const second = claimSourceLock(ctx.dataDir);

  onTestFinished(() => second?.release());

  expect(second).not.toBeNull();
});
