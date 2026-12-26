import { expect, test } from 'bun:test';
import { sql } from 'kysely';
import { createTestStore } from '../test-utils/create-test-store.ts';
import { demoOwner, seedItems } from '../test-utils/demo-owner.ts';
import { readRejection } from '../test-utils/read-rejection.ts';
import { isStoreFailure } from './is-store-failure.ts';

test('it tells a store that refuses a write from a statement that is wrong by itself', async () => {
  const store = await createTestStore([demoOwner]);

  const item = { id: 'i-1', label: null };

  const clashed = await readRejection(
    store.withWriteTransaction((tx) => seedItems(demoOwner.toTables(tx), [item, item])),
  );

  const misnamed = await readRejection(
    store.withWriteTransaction((tx) =>
      sql`select * from no_such_table`.execute(demoOwner.toTables(tx)),
    ),
  );

  await store.withWriteTransaction((tx) =>
    sql`create trigger jam before insert on demo_items begin select raise(abort, 'full'); end`.execute(
      demoOwner.toTables(tx),
    ),
  );

  const refused = await readRejection(
    store.withWriteTransaction((tx) => seedItems(demoOwner.toTables(tx), item)),
  );

  expect({
    clashed: isStoreFailure(clashed),
    misnamed: isStoreFailure(misnamed),
    refused: isStoreFailure(refused),
    thrown: isStoreFailure(new Error('the label is missing')),
  }).toStrictEqual({ clashed: false, misnamed: false, refused: true, thrown: false });
});
