import { expect, test } from 'bun:test';
import { createTestStore, demoOwner, seedBlobs, seedItems } from '@heynixie/storage/test-utils';
import { readStoreRows } from './read-store-rows.ts';

test('it returns the rows of each table under its name, with an empty table too', async () => {
  const store = await createTestStore([demoOwner]);

  await store.withWriteTransaction(async (tx) => {
    const tables = demoOwner.toTables(tx);

    await seedItems(tables, [
      { id: 'i-1', label: 'trowel' },
      { id: 'i-2', label: null },
    ]);

    await seedBlobs(tables, { id: 'b-1', body: Uint8Array.of(7, 8) });
  });

  const tables = await readStoreRows(store);

  expect(tables).toIncludeAllMembers([
    { table: 'demo_blobs', rows: [{ id: 'b-1', body: Uint8Array.of(7, 8) }] },
    {
      table: 'demo_items',
      rows: [
        { id: 'i-1', label: 'trowel' },
        { id: 'i-2', label: null },
      ],
    },
    { table: 'demo_counters', rows: [] },
  ]);
});
