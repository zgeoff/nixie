import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { installNixie } from '../install-nixie.ts';
import { writeJourneyStore } from './write-journey-store.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'journey-store-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  return { folder, write: writeJourneyStore };
}

test('it installs a fresh store with a new root key when no imported store is named', async () => {
  const ctx = await setupTest();
  const store = await ctx.write(ctx.folder, undefined);
  const key = await Bun.file(store.rootKeyPath).bytes();

  expect({ store, key: key.length, again: installNixie(store).kind }).toStrictEqual({
    store: {
      dataPath: join(ctx.folder, 'nixie.db'),
      rootKeyPath: join(ctx.folder, 'root.key'),
    },
    key: 32,
    again: expect.not.stringMatching(/^installed$/u),
  });
});

test('it copies the named imported store and its root key byte for byte', async () => {
  const ctx = await setupTest();

  const importedDir = join(ctx.folder, 'imported');
  const caseDir = join(ctx.folder, 'case');

  await mkdir(importedDir);
  await mkdir(caseDir);

  const imported = await ctx.write(importedDir, undefined);
  const store = await ctx.write(caseDir, importedDir);

  const [data, importedData, key, importedKey] = await Promise.all(
    [store.dataPath, imported.dataPath, store.rootKeyPath, imported.rootKeyPath].map((path) =>
      Bun.file(path).bytes(),
    ),
  );

  expect({ store, data, key }).toStrictEqual({
    store: { dataPath: join(caseDir, 'nixie.db'), rootKeyPath: join(caseDir, 'root.key') },
    data: importedData,
    key: importedKey,
  });
});
