import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeDiskMarker } from './make-disk-marker.ts';

async function setupTest() {
  const home = await mkdtemp(join(tmpdir(), 'disk-marker-'));

  onTestFinished(() => rm(home, { recursive: true, force: true }));

  const folders = { home, profile: join(home, 'profile'), files: join(home, 'files') };

  await mkdir(folders.profile);
  await mkdir(folders.files);

  return { folders };
}

test('it tells of a new disk once, and never again after the guest starts anew', async () => {
  const ctx = await setupTest();
  const takeFirst = await makeDiskMarker(ctx.folders);

  const told = [await takeFirst(), await takeFirst()];

  const takeSecond = await makeDiskMarker(ctx.folders);

  expect([...told, await takeSecond()]).toStrictEqual([true, false, false]);
});

test('it reads a disk that holds a copied browser profile as used', async () => {
  const ctx = await setupTest();

  await mkdir(join(ctx.folders.profile, 'Default'));

  const takeIsNewDisk = await makeDiskMarker(ctx.folders);
  const isNew = await takeIsNewDisk();

  expect(isNew).toBe(false);
});

test('it reads a disk that holds a copied file as used', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.folders.files, 'beds.txt'), 'north');

  const takeIsNewDisk = await makeDiskMarker(ctx.folders);
  const isNew = await takeIsNewDisk();

  expect(isNew).toBe(false);
});
