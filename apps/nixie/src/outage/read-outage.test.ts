import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readOutage } from './read-outage.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-outage-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  return { folder };
}

test('it reads no outage from a path that holds no file it can read', async () => {
  const ctx = setupTest();

  const outage = await readOutage(ctx.folder, 5000);

  expect(outage).toBeNull();
});

test('it reads how long nixie was off from the time in the file', async () => {
  const ctx = setupTest();
  const path = join(ctx.folder, 'nixie.db.alive');

  writeFileSync(path, '1000');

  const outage = await readOutage(path, 1000 + 60 * 60_000);

  expect(outage).toStrictEqual({ fromMs: 1000, toMs: 1000 + 60 * 60_000 });
});
