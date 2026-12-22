import { expect, test } from 'bun:test';
import { chmodSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createFolderStorage } from '@heynixie/files';
import { toSettledResult } from '@zgeoff/std';
import { createTempDir } from '@zgeoff/testing/fs';
import { openNodeFolder } from './open-node-folder.ts';
import { writeFolderFlushed } from './write-folder-flushed.ts';

function setupTest() {
  const path = createTempDir('nixie-folder').path;
  const bytesPath = join(path, 'bytes');
  const folder = openNodeFolder(bytesPath);

  // Each folder that a write through openCounted flushed, with what it held then.
  const flushed: { readonly folder: string; readonly names: readonly string[] }[] = [];

  return {
    path,
    bytesPath,
    flushed,

    // The storage at a path, whose folder flushes are kept in flushed.
    openCounted: (countedPath: string) =>
      createFolderStorage(
        openNodeFolder(countedPath, async (flushedPath) => {
          const names = readdirSync(flushedPath).toSorted();

          await writeFolderFlushed(flushedPath);

          flushed.push({ folder: flushedPath, names });
        }),
      ),
    folder,
    storage: createFolderStorage(folder),

    // The same folder, where every rename fails, as a process killed before its rename leaves it.
    stopBeforeRename: createFolderStorage({
      ...folder,
      rename: () => Promise.reject(new Error('killed before the rename')),
    }),
    readNames: () => readdirSync(bytesPath).toSorted(),
  };
}

test('it writes a file under its name alone, and reads its bytes back', async () => {
  const ctx = setupTest();

  await ctx.storage.write('fle-1', Uint8Array.from([1, 2, 3]));

  const read = await ctx.storage.read('fle-1');

  expect({ read, names: ctx.readNames() }).toStrictEqual({
    read: Uint8Array.from([1, 2, 3]),
    names: ['fle-1'],
  });
});

test('it reads a file that is not there as null', async () => {
  const ctx = setupTest();

  const read = await ctx.storage.read('fle-1');

  expect(read).toBeNull();
});

test('it leaves nothing under the name of a file whose write stopped before the rename', async () => {
  const ctx = setupTest();

  await ctx.stopBeforeRename.write('fle-1', Uint8Array.from([1, 2, 3])).catch(() => {});

  const read = await ctx.storage.read('fle-1');

  expect({ read, names: ctx.readNames() }).toStrictEqual({ read: null, names: ['fle-1.partial'] });
});

test('it removes a file and the part of it that a stopped write left', async () => {
  const ctx = setupTest();

  await ctx.storage.write('fle-1', Uint8Array.from([1]));
  await ctx.folder.writeFlushed('fle-1.partial', Uint8Array.from([2]));
  await ctx.storage.remove('fle-1');

  expect(ctx.readNames()).toStrictEqual([]);
});

test('it flushes the folder above each one it makes, then the folder once a file has its name, before the write returns', async () => {
  const ctx = setupTest();
  const kept = join(ctx.path, 'kept');

  await ctx.openCounted(join(kept, 'bytes')).write('fle-1', Uint8Array.from([1]));

  expect(ctx.flushed).toStrictEqual([
    { folder: dirname(ctx.path), names: expect.any(Array) },
    { folder: ctx.path, names: ['kept'] },
    { folder: kept, names: ['bytes'] },
    { folder: join(kept, 'bytes'), names: ['fle-1'] },
  ]);
});

test('it flushes the folder above one that was already there, whose name a stopped write may have left unflushed', async () => {
  const ctx = setupTest();

  mkdirSync(ctx.bytesPath);

  await ctx.openCounted(ctx.bytesPath).write('fle-1', Uint8Array.from([1]));

  expect(ctx.flushed).toStrictEqual([
    { folder: ctx.path, names: ['bytes'] },
    { folder: ctx.bytesPath, names: ['fle-1'] },
  ]);
});

test.each([
  { title: 'was already there', made: 'bytes' },
  { title: 'it makes', made: '.' },
])('it writes a file into a folder that $title, under a parent it may not read', async (row) => {
  const ctx = setupTest();

  mkdirSync(join(ctx.path, row.made), { recursive: true });
  chmodSync(ctx.path, 0o311);

  const saved = await toSettledResult(ctx.storage.write('fle-1', Uint8Array.from([1])));

  // the temp folder can't be removed while it may not be read
  chmodSync(ctx.path, 0o755);

  expect({ saved: saved.status, names: ctx.readNames() }).toStrictEqual({
    saved: 'fulfilled',
    names: ['fle-1'],
  });
});
