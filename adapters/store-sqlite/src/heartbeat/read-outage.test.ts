import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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

test('it reads no outage when the file beside the store can not be read', async () => {
  const ctx = setupTest();
  const dataPath = join(ctx.folder, 'nixie.db');

  mkdirSync(`${dataPath}.alive`);

  const outage = await readOutage(dataPath, 5000, 0);

  expect(outage).toBeNull();
});

test('it reads how long nixie was off from the time in the file', async () => {
  const ctx = setupTest();
  const dataPath = join(ctx.folder, 'nixie.db');

  writeFileSync(`${dataPath}.alive`, '1000');

  const outage = await readOutage(dataPath, 1000 + 60 * 60_000, 10 * 60_000);

  expect(outage).toStrictEqual({ fromMs: 1000, toMs: 1000 + 60 * 60_000 });
});
