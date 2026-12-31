import { expect, test } from 'bun:test';
import { chmodSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import type { KeptFile } from '../files-folder/list-missing-files.ts';
import { writeFolderFlushed } from '../files-folder/write-folder-flushed.ts';
import { writeMissingFiles } from './write-missing-files.ts';

function setupTest() {
  const path = createTempDir('nixie-missing-files').path;
  const from = join(path, 'saved');
  const to = join(path, 'files');

  // Each folder that the restore flushed, with what it held then.
  const flushed: { readonly folder: string; readonly names: readonly string[] }[] = [];

  return {
    path,
    from,
    to,
    flushed,
    writeMissing: (
      kept: readonly KeptFile[],
      options: Parameters<typeof writeMissingFiles>[2] = {},
    ) =>
      writeMissingFiles({ from, to }, kept, {
        flushFolder: async (flushedPath) => {
          const names = readdirSync(flushedPath).toSorted();

          await writeFolderFlushed(flushedPath);

          flushed.push({ folder: flushedPath, names });
        },
        ...options,
      }),
  };
}

test('it flushes the folder above, then the folder once the restored files have their names, when a stopped restore had made it', async () => {
  const ctx = setupTest();

  mkdirSync(ctx.from);
  mkdirSync(ctx.to);
  writeFileSync(join(ctx.from, 'fle-1'), 'a picture of the beans');

  await ctx.writeMissing([
    { name: 'fle-1', sealedBytes: 22, mediaType: 'image/png', uploadedAtMs: 1000 },
  ]);

  expect(ctx.flushed).toStrictEqual([
    { folder: ctx.path, names: ['files', 'saved'] },
    { folder: ctx.to, names: ['fle-1'] },
  ]);
});

test('it lets no other user read a restored file when something opened the backup to all', async () => {
  const ctx = setupTest();

  mkdirSync(ctx.from);
  writeFileSync(join(ctx.from, 'fle-1'), 'a picture of the beans');
  chmodSync(join(ctx.from, 'fle-1'), 0o644);

  await ctx.writeMissing([
    { name: 'fle-1', sealedBytes: 22, mediaType: 'image/png', uploadedAtMs: 1000 },
  ]);

  expect(statSync(join(ctx.to, 'fle-1')).mode & 0o777).toBe(0o600);
});

test('it gives an attachment no name when its copy is cut short', async () => {
  const ctx = setupTest();

  mkdirSync(ctx.from);
  writeFileSync(join(ctx.from, 'fle-1'), 'a picture');

  const incomplete = await ctx.writeMissing(
    [{ name: 'fle-1', sealedBytes: 9, mediaType: 'image/png', uploadedAtMs: 1000 }],
    {
      copyAttachment: (_source, partial) => {
        writeFileSync(String(partial), 'a');

        return Promise.resolve();
      },
    },
  );

  expect({ incomplete, destination: readdirSync(ctx.to) }).toStrictEqual({
    incomplete: { name: 'fle-1', sealedBytes: 9, mediaType: 'image/png', uploadedAtMs: 1000 },
    destination: [],
  });
});
