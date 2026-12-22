import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFolderStorage } from '@heynixie/files';
import { openNodeFolder } from './open-node-folder.ts';
import { writeFolderFlushed } from './write-folder-flushed.ts';

function setupTest() {
  const path = mkdtempSync(join(tmpdir(), 'nixie-folder-'));

  onTestFinished(() => {
    rmSync(path, { recursive: true, force: true });
  });

  const bytesPath = join(path, 'bytes');
  const folder = openNodeFolder(bytesPath);

  return {
    path,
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

test('it flushes the folders it made, then the folder once a file has its name, before the write returns', async () => {
  const ctx = setupTest();
  const flushed: { readonly folder: string; readonly names: readonly string[] }[] = [];

  const folder = openNodeFolder(join(ctx.path, 'kept', 'bytes'), async (path) => {
    const names = readdirSync(path);

    await writeFolderFlushed(path);

    flushed.push({ folder: path, names });
  });

  const storage = createFolderStorage(folder);

  await storage.write('fle-1', Uint8Array.from([1]));
  await storage.write('fle-2', Uint8Array.from([2]));

  expect(flushed).toStrictEqual([
    { folder: join(ctx.path, 'kept'), names: ['bytes'] },
    { folder: ctx.path, names: ['kept'] },
    { folder: join(ctx.path, 'kept', 'bytes'), names: ['fle-1'] },
    {
      folder: join(ctx.path, 'kept', 'bytes'),
      names: expect.toIncludeSameMembers(['fle-1', 'fle-2']),
    },
  ]);
});
