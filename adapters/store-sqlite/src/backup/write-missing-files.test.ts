import { expect, test } from 'bun:test';
import { chmodSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { writeFolderFlushed } from '../files-folder/write-folder-flushed.ts';
import { writeMissingFiles } from './write-missing-files.ts';

function setupTest() {
  const path = createTempDir('nixie-missing-files').path;
  const from = join(path, 'saved');
  const to = join(path, 'files');
  const storeStage = join(path, 'store-stage');

  mkdirSync(storeStage);

  // Each folder that the restore flushed, with what it held then.
  const flushed: { readonly folder: string; readonly names: readonly string[] }[] = [];

  return {
    path,
    from,
    to,
    flushed,
    writeMissing: () =>
      writeMissingFiles({ from, to }, [], storeStage, {
        flushFolder: async (flushedPath) => {
          const names = readdirSync(flushedPath).toSorted();

          await writeFolderFlushed(flushedPath);

          flushed.push({ folder: flushedPath, names });
        },
      }),
  };
}

test('it flushes the folder above, then the folder once the restored files have their names, when a stopped restore had made it', async () => {
  const ctx = setupTest();

  mkdirSync(ctx.from);
  mkdirSync(ctx.to);
  writeFileSync(join(ctx.from, 'fle-1'), 'a picture of the beans');

  await ctx.writeMissing();

  expect(ctx.flushed).toStrictEqual([
    { folder: ctx.path, names: ['files', 'saved', 'store-stage'] },
    { folder: ctx.to, names: ['fle-1'] },
  ]);
});

test('it lets no other user read a restored file when something opened the backup to all', async () => {
  const ctx = setupTest();

  mkdirSync(ctx.from);
  writeFileSync(join(ctx.from, 'fle-1'), 'a picture of the beans');
  chmodSync(join(ctx.from, 'fle-1'), 0o644);

  await ctx.writeMissing();

  expect(statSync(join(ctx.to, 'fle-1')).mode & 0o777).toBe(0o600);
});
