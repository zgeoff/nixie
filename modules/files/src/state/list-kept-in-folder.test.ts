import { expect, test } from 'bun:test';
import { createTestStore } from '@heynixie/storage/test-utils';
import invariant from 'tiny-invariant';
import { createStoreStorage } from '../storage/create-store-storage.ts';
import { startFilesHost } from '../test-utils/start-files-host.ts';
import { listKeptInFolder } from './list-kept-in-folder.ts';

test('it lists each saved file, and leaves out one that was forgotten', async () => {
  const host = await startFilesHost();
  const kept = await host.writeFile('home', {});
  const forgotten = await host.writeFile('home', {});

  await host.forgetFile(forgotten);

  const sealed = await host.outside.storage.read(kept);

  invariant(sealed !== null, 'the kept attachment was written');

  const listed = await listKeptInFolder(host.host.store);

  expect(listed).toStrictEqual([
    {
      name: kept,
      sealedBytes: sealed.byteLength,
      mediaType: 'text/csv',
      uploadedAtMs: host.host.clock.now(),
    },
  ]);
});

test('it lists a saved file that the list of files hides', async () => {
  const host = await startFilesHost();
  const part = await host.writeFile(null, {}, { isListed: false });
  const listed = await listKeptInFolder(host.host.store);

  expect(listed.map((file) => file.name)).toStrictEqual([part]);
});

test("it leaves out a file whose bytes nixie's own store holds", async () => {
  const host = await startFilesHost();
  const outside = await host.writeFile('home', {});
  const inside = await host.writeFile('home', {});

  await createStoreStorage(host.host.store).write(inside, new Uint8Array([1, 2, 3]));

  const listed = await listKeptInFolder(host.host.store);

  expect(listed.map((file) => file.name)).toStrictEqual([outside]);
});

test('it lists none for a store that has no table of files yet', async () => {
  const store = await createTestStore([]);
  const listed = await listKeptInFolder(store);

  expect(listed).toStrictEqual([]);
});
