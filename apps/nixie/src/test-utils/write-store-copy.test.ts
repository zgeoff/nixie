import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeStoreCopy } from './write-store-copy.ts';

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

  const installed = { data: Uint8Array.of(1, 2), rootKey: new Uint8Array(32).fill(7) };

  const first = await writeStoreCopy(ctx.first, installed);

  await writeFile(first.dataPath, 'changed');
  await writeFile(first.rootKeyPath, 'changed');

  const second = await writeStoreCopy(ctx.second, installed);

  expect({
    data: await Bun.file(second.dataPath).bytes(),
    rootKey: await Bun.file(second.rootKeyPath).bytes(),
  }).toStrictEqual(installed);
});
