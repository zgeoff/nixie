import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeDiskMarker } from './make-disk-marker.ts';

async function setupTest() {
  const home = await mkdtemp(join(tmpdir(), 'disk-marker-'));

  onTestFinished(() => rm(home, { recursive: true, force: true }));

  return { home };
}

test('it tells of a new disk once, and never again after the guest starts anew', async () => {
  const ctx = await setupTest();
  const takeFirst = await makeDiskMarker(ctx.home);

  const told = [await takeFirst(), await takeFirst()];

  const takeSecond = await makeDiskMarker(ctx.home);

  expect([...told, await takeSecond()]).toStrictEqual([true, false, false]);
});

test('it reads a disk that holds a copied browser profile as used', async () => {
  const ctx = await setupTest();

  await mkdir(join(ctx.home, 'profile', 'Default'), { recursive: true });

  const takeIsNewDisk = await makeDiskMarker(ctx.home);
  const isNew = await takeIsNewDisk();

  expect(isNew).toBe(false);
});
