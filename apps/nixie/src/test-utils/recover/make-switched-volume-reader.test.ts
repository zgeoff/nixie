import { expect, test } from 'bun:test';
import { rm, statfs, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { makeSwitchedVolumeReader } from './make-switched-volume-reader.ts';

function setupTest() {
  const folder = createTempDir('switched-volume').path;
  const fullPath = join(folder, 'disk-full');

  return { folder, fullPath, readVolume: makeSwitchedVolumeReader(fullPath) };
}

test('it reads a volume as 93% full while a file lies at the path', async () => {
  const ctx = setupTest();

  await writeFile(ctx.fullPath, '');

  const volume = await ctx.readVolume(ctx.folder);

  expect(volume).toStrictEqual({ blocks: 100, bavail: 7 });
});

test('it reads the real volume again once the file is gone', async () => {
  const ctx = setupTest();

  await writeFile(ctx.fullPath, '');
  await rm(ctx.fullPath);

  const volume = await ctx.readVolume(ctx.folder);
  const real = await statfs(ctx.folder);

  // what is free of a volume changes while a test runs, and its size doesn't
  expect(volume.blocks).toBe(real.blocks);
});
