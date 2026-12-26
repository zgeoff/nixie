import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readInstalledStore } from './read-installed-store.ts';
import type { InstalledStoreBytes } from './read-installed-store.ts';
import { writeJourneyStore } from './write-journey-store.ts';

async function setupTest() {
  const root = await mkdtemp(join(tmpdir(), 'nixie-store-copy-'));

  onTestFinished(() => rm(root, { recursive: true, force: true }));

  return {
    first: await mkdtemp(join(root, 'first-')),
    second: await mkdtemp(join(root, 'second-')),
  };
}

test('it copies the prepared data and key even after another copy changed both files', async () => {
  const ctx = await setupTest();
  const installed = await readInstalledStore(Date.UTC(2026, 11, 16, 12));
  const first = await writeJourneyStore(ctx.first);

  await writeFile(first.dataPath, 'changed');
  await writeFile(first.rootKeyPath, 'changed');

  const second = await writeJourneyStore(ctx.second);

  const copied: InstalledStoreBytes = {
    data: await readFile(second.dataPath),
    rootKey: await Bun.file(second.rootKeyPath).bytes(),
  };

  expect(copied).toStrictEqual(installed);
});
