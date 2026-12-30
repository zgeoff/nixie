import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { COPY_FILES, writeStoreCopy } from '../write-store-copy.ts';
import { openTestStore } from './open-test-store.ts';
import { readTableRows } from './read-table-rows.ts';
import { seedLostCopyMark } from './seed-lost-copy-mark.ts';

test('it empties the mark and leaves its table', async () => {
  const folder = createTempDir('seed-lost-copy-mark').path;

  const store = await openTestStore(join(folder, 'store.db'), {
    owners: [],
    onCommitHookError: () => {},
  });

  await writeStoreCopy(store, {
    folder: join(folder, 'copy'),
    copyID: 'copy',
    takenAtMs: 0,
    apart: [],
  });

  await store.close();

  const copied = join(folder, 'copy', COPY_FILES.data);

  seedLostCopyMark(copied);

  expect(readTableRows(copied, 'storage_copy')).toStrictEqual([]);
});
